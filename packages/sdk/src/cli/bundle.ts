// Makes plugins from the prebuilt ones of the engine. plutil and codesign are part of macOS, not of Xcode.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { hashPath } from './cache.ts';
import type { Graph, PluginInfo, Problem } from './graph/graph.ts';
import { libraryName } from './own-blocks.ts';
import { checkPresets, presetFolder } from './presets.ts';

export type BundleFormat = 'clap' | 'vst3' | 'au' | 'auv3' | 'standalone';

interface FormatInfo {
  /** The name in the engine. */
  source: string;
  extension: string;
  /** The bundle with the plugin in it, from the outer one. */
  plugin: string;
}

export const bundleFormats: Record<BundleFormat, FormatInfo> = {
  clap: { source: 'React2AP.clap', extension: '.clap', plugin: '' },
  vst3: { source: 'React2AP.vst3', extension: '.vst3', plugin: '' },
  au: { source: 'React2AP.component', extension: '.component', plugin: '' },
  auv3: { source: 'React2AP.app', extension: '.app', plugin: 'Contents/PlugIns/React2AP.appex' },
  // Not for macOS, where the app of auv3 runs the plugin.
  standalone:
    process.platform === 'linux'
      ? { source: 'React2AP', extension: '', plugin: '' }
      : { source: 'React2AP.exe', extension: '.exe', plugin: '' },
};

const audioUnitTags: Record<PluginInfo['kind'], string> = {
  effect: 'Effects',
  instrument: 'Synthesizer',
  midi: 'MIDI',
};

const platformFormats: Partial<Record<NodeJS.Platform, BundleFormat[]>> = {
  darwin: ['clap', 'vst3', 'au', 'auv3'],
  win32: ['clap', 'vst3', 'standalone'],
  linux: ['clap', 'vst3', 'standalone'],
};

/** The formats that can be made on this system. */
export const availableFormats = platformFormats[process.platform] ?? [];

/** Why this system cannot make `formats`. Empty when it can. */
export function checkPlatform(formats: BundleFormat[]): Problem[] {
  const fail = (message: string) => [{ code: 'E_PLATFORM', path: '', message }];
  if (availableFormats.length === 0) return fail(`Plugins can only be made on macOS, Windows and Linux, not on ${process.platform}`);
  const missing = formats.filter((format) => !availableFormats.includes(format));
  if (missing.length === 0) return [];
  return fail(
    process.platform === 'darwin'
      ? `${missing.join(' and ')} can only be made on Windows and Linux. On macOS the app of auv3 runs the plugin on its own`
      : `${missing.join(' and ')} can only be made on macOS`,
  );
}

export interface BundleContents {
  problems: Problem[];
  warnings: string[];
  /** The resources, the presets and the library with own blocks: `from` in the project, `to` in the resources of a bundle. */
  files: { from: string; to: string }[];
}

/** Finds the files that a graph needs. Those that are missing are in `files` too. */
export function findContents(root: string, graph: Graph, library: string | undefined): BundleContents {
  const presets = checkPresets(root, graph);
  const missing = graph.graph.resources.flatMap(({ default: file }, index) =>
    file === null || existsSync(join(root, file))
      ? []
      : [{ code: 'E_RESOURCE', path: `graph.resources[${index}].default`, message: `There is no file ${file}` }],
  );
  return {
    problems: [...missing, ...presets.problems],
    warnings: presets.warnings,
    files: [
      ...graph.graph.resources.flatMap(({ default: file }) => (file === null ? [] : [{ from: file, to: file }])),
      ...presets.names.map((name) => ({ from: `${presetFolder}/${name}`, to: `presets/${name}` })),
      ...(library === undefined ? [] : [{ from: relative(root, library), to: libraryName }]),
    ],
  };
}

/** Formats that are a single file on Windows and Linux. The engine looks for the folder Resources next to it. */
const isSingleFile = (format: BundleFormat): boolean => format === 'clap' || format === 'standalone';

export interface BundlePlace {
  /** What a host loads. */
  file: string;
  /** Everything that belongs to it: the same path, or the folder around a plugin that is a single file. */
  whole: string;
}

/** Where the bundle of a plugin is in `folder`. */
export function placeBundle(folder: string, plugin: PluginInfo, format: BundleFormat): BundlePlace {
  // Names may have characters that files cannot have.
  const name = plugin.name.replace(/[\p{Cc}/\\:*?"<>|]/gu, '_').replace(/^\./, '_');
  const fileName = name + bundleFormats[format].extension;
  if (process.platform === 'darwin' || !isSingleFile(format)) return { file: join(folder, fileName), whole: join(folder, fileName) };
  // Each has a folder of its own. Windows drops dots and spaces at the end of a name.
  const whole = join(folder, format === 'standalone' ? `${name} App` : name.replace(/[. ]+$/, '_'));
  return { file: join(whole, fileName), whole };
}

export interface ResourceParts {
  root: string;
  /** The contents of `graph.json`. */
  graph: string;
  files: BundleContents['files'];
  /** Adds the screen to the resources. */
  addScreen: (resources: string) => void;
}

export interface BundleParts extends ResourceParts {
  format: BundleFormat;
  /** The bundle of the engine. */
  source: string;
}

/** Writes what the engine reads into the folder `resources`. */
export function writeResources(resources: string, { root, graph, files, addScreen }: ResourceParts): void {
  mkdirSync(resources, { recursive: true });
  writeFileSync(join(resources, 'graph.json'), graph);
  addScreen(resources);
  for (const { from, to } of files) {
    mkdirSync(dirname(join(resources, to)), { recursive: true });
    cpSync(join(root, from), join(resources, to));
  }
}

/** Tries again for a while, because Windows refuses to change what another program has open for a moment. */
export function retry(action: () => void): void {
  for (let left = 20; ; --left) {
    try {
      return action();
    } catch (error) {
      if (left === 0 || !['EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

/** Makes a bundle anew. */
export function makeBundle(place: BundlePlace, parts: BundleParts): void {
  if (process.platform === 'darwin') makeMacBundle(place.file, parts);
  else makePlainBundle(place, parts);
}

/** The program in a bundle for Windows or Linux. Hosts look for a file with the name of the bundle. */
export function findProgram(file: string, format: BundleFormat): string {
  if (isSingleFile(format)) return file;
  if (process.platform === 'win32') return join(file, 'Contents/x86_64-win', basename(file));
  const folder = `Contents/${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-linux`;
  return join(file, folder, `${basename(file, bundleFormats[format].extension)}.so`);
}

/** The folder that the engine reads in a bundle. */
function findResources(file: string, format: BundleFormat): string {
  if (process.platform === 'darwin') return join(file, bundleFormats[format].plugin, 'Contents/Resources');
  return isSingleFile(format) ? join(dirname(file), 'Resources') : join(file, 'Contents/Resources');
}

/** The library with own blocks in a bundle. Undefined when the plugin has none. */
export function findLibrary(file: string, format: BundleFormat): string | undefined {
  const library = join(findResources(file, format), libraryName);
  return existsSync(library) ? library : undefined;
}

/** For Windows and Linux, whose bundles have no description or signature of their own. */
function makePlainBundle(place: BundlePlace, { format, source, ...parts }: BundleParts): void {
  const { file, whole } = place;
  const program = findProgram(file, format);
  const sourceProgram = findProgram(source, format);
  const resources = findResources(file, format);
  const remove = (path: string) => {
    try {
      retry(() => rmSync(path, { recursive: true, force: true }));
    } catch (error) {
      throw new Error(`Cannot replace ${path}. A program may be using it: ${(error as Error).message}`);
    }
  };
  // A program that a host has loaded cannot be removed. It stays when it is right, so that the rest can change.
  if (hashPath(program) === hashPath(sourceProgram)) {
    remove(resources);
  } else {
    remove(whole);
    mkdirSync(dirname(program), { recursive: true });
    cpSync(sourceProgram, program);
  }
  writeResources(resources, parts);
}

function makeMacBundle(file: string, { format, source, ...parts }: BundleParts): void {
  // Removed instead of written over, because a host may have the old one loaded.
  rmSync(file, { recursive: true, force: true });
  cpSync(source, file, { recursive: true });
  writeResources(findResources(file, format), parts);
  describeBundle(file, format, (JSON.parse(parts.graph) as Graph).plugin);
  // That of the engine no longer fits.
  signBundle(file, format, '-');
}

type Properties = Record<string, unknown>;

/** Writes what differs between plugins to the `Info.plist` files of a bundle. */
function describeBundle(bundle: string, format: BundleFormat, plugin: PluginInfo): void {
  // Apple only takes numbers here, so 1.2.0-beta.1 becomes 1.2.0.
  const version = /^\d+\.\d+\.\d+/.exec(plugin.version)![0];
  const describe = (folder: string, id: string, change?: (properties: Properties) => void) => {
    const file = join(folder, 'Contents/Info.plist');
    const properties = JSON.parse(runTool('plutil', ['-convert', 'json', '-o', '-', file])) as Properties;
    Object.assign(properties, {
      CFBundleIdentifier: id,
      CFBundleName: plugin.name,
      CFBundleShortVersionString: version,
      CFBundleVersion: version,
    });
    change?.(properties);
    runTool('plutil', ['-convert', 'xml1', '-o', file, '-'], JSON.stringify(properties));
  };
  const describeUnit = (holder: Properties) => {
    const [unit] = holder['AudioComponents'] as [Properties];
    const [major, minor, patch] = version.split('.').map(Number) as [number, number, number];
    Object.assign(unit, plugin.formats.au, {
      name: `${plugin.vendor}: ${plugin.name}`,
      description: plugin.name,
      version: major * 0x10000 + Math.min(minor, 255) * 0x100 + Math.min(patch, 255),
      ...(unit['tags'] ? { tags: [audioUnitTags[plugin.kind]] } : {}),
    });
  };

  if (format === 'auv3') {
    describe(bundle, `${plugin.id}.app`);
    // The id of an extension has to start with that of its app.
    describe(join(bundle, bundleFormats.auv3.plugin), `${plugin.id}.app.extension`, ({ NSExtension }) =>
      describeUnit((NSExtension as { NSExtensionAttributes: Properties }).NSExtensionAttributes),
    );
  } else {
    describe(bundle, `${plugin.id}.${format === 'au' ? 'component' : format}`, format === 'au' ? describeUnit : undefined);
  }
}

/** Replaces the signature of a bundle for macOS. The identity `-` belongs to nobody. */
export function signBundle(bundle: string, format: BundleFormat, identity: string, options: string[] = []): void {
  const sign = (folder: string) =>
    // Without its entitlements, the system does not register an extension.
    runTool('codesign', ['--sign', identity, '--force', '--preserve-metadata=entitlements', ...options, folder]);
  // From the inside out, because the outer signature covers the inner one.
  const library = findLibrary(bundle, format);
  if (library !== undefined) sign(library);
  if (format === 'auv3') sign(join(bundle, bundleFormats.auv3.plugin));
  sign(bundle);
}

export function runTool(name: string, args: string[], input?: string): string {
  try {
    return execFileSync(`/usr/bin/${name}`, args, { encoding: 'utf8', input, stdio: 'pipe' });
  } catch (error) {
    const { stderr, message } = error as Error & { stderr?: string };
    throw new Error(`${name} failed: ${stderr?.trim() || message}`);
  }
}
