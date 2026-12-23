// The macOS bundles of the engine. plutil and codesign are part of macOS, not of Xcode.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Graph, PluginInfo, Problem } from './graph/graph.ts';
import { checkPresets, presetFolder } from './presets.ts';

export type BundleFormat = 'clap' | 'vst3' | 'au' | 'auv3';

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
};

const audioUnitTags: Record<PluginInfo['kind'], string> = {
  effect: 'Effects',
  instrument: 'Synthesizer',
  midi: 'MIDI',
};

/** What is wrong with this system. Empty when bundles can be made on it. */
export const checkPlatform = (): Problem[] =>
  process.platform === 'darwin'
    ? []
    : [{ code: 'E_PLATFORM', path: '', message: `Bundles can only be made on macOS for now, not on ${process.platform}` }];

export interface BundleContents {
  problems: Problem[];
  warnings: string[];
  /** The resources and presets: `from` in the project, `to` in the resources of a bundle. */
  files: { from: string; to: string }[];
}

/** Finds the files that a graph needs. Those that are missing are in `files` too. */
export function findContents(root: string, graph: Graph): BundleContents {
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
    ],
  };
}

/** Names may have characters that files cannot have. */
export const bundleName = (plugin: PluginInfo, format: BundleFormat): string =>
  plugin.name.replace(/[\p{Cc}/\\:*?"<>|]/gu, '_').replace(/^\./, '_') + bundleFormats[format].extension;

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

/** Makes the bundle `file` anew. */
export function makeBundle(file: string, { format, source, ...parts }: BundleParts): void {
  // Removed instead of written over, because a host may have the old one loaded.
  rmSync(file, { recursive: true, force: true });
  cpSync(source, file, { recursive: true });
  writeResources(join(file, bundleFormats[format].plugin, 'Contents/Resources'), parts);
  describeBundle(file, format, (JSON.parse(parts.graph) as Graph).plugin);
  signBundle(file, format);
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

/** Replaces the signature of the engine, which no longer fits, with one that belongs to nobody. */
function signBundle(bundle: string, format: BundleFormat): void {
  const sign = (folder: string) =>
    // Without its entitlements, the system does not register an extension.
    runTool('codesign', ['--sign', '-', '--force', '--preserve-metadata=entitlements', folder]);
  // From the inside out, because the outer signature covers the inner one.
  if (format === 'auv3') sign(join(bundle, bundleFormats.auv3.plugin));
  sign(bundle);
}

function runTool(name: string, args: string[], input?: string): string {
  try {
    return execFileSync(`/usr/bin/${name}`, args, { encoding: 'utf8', input, stdio: 'pipe' });
  } catch (error) {
    const { stderr, message } = error as Error & { stderr?: string };
    throw new Error(`${name} failed: ${stderr?.trim() || message}`);
  }
}
