// Signs finished bundles in the name of the developer. The settings are variables of the environment, so that they
// stay out of the project. Nothing here prints or stores the command for Windows, which may have a password in it.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { findLibrary, findProgram, runTool, signBundle, type BundleFormat, type BundlePlace } from './bundle.ts';
import type { Problem } from './graph/graph.ts';

const workFolder = '.react2ap/sign';

export interface SignedBundle {
  format: BundleFormat;
  place: BundlePlace;
}

export interface Signer {
  /** Tells apart who signed. Has no secrets in it. */
  id: string;
  /** Throws when a bundle cannot be signed. */
  sign: (root: string, bundles: SignedBundle[]) => void;
}

/** Reads the settings for this system. */
export function findSigner(): { signer: Signer } | { problems: Problem[] } {
  if (process.platform === 'linux') return { problems: [signProblem('Plugins for Linux have no signature. Build without --sign')] };
  const isWindows = process.platform === 'win32';
  const names = isWindows ? ['REACT2AP_SIGN_COMMAND'] : ['REACT2AP_SIGN_IDENTITY', 'REACT2AP_NOTARY_PROFILE'];
  const values = names.map((name) => process.env[name] ?? '');
  const missing = names.filter((_, index) => values[index] === '');
  if (missing.length > 0) {
    const help = isWindows
      ? 'It is the command that signs the file whose path comes after it, such as signtool sign with its options'
      : 'They are the name of a Developer ID Application certificate and a profile of `xcrun notarytool store-credentials`';
    return { problems: [signProblem(`--sign needs the environment variable ${missing.join(' and ')}. ${help}`)] };
  }
  const [first, second] = values as [string, string];
  return {
    signer: isWindows
      ? { id: 'windows', sign: (root, bundles) => signForWindows(root, bundles, first) }
      : { id: first, sign: (root, bundles) => signForMac(root, bundles, first, second) },
  };
}

export const signProblem = (message: string): Problem => ({ code: 'E_SIGN', path: '', message });

function signForMac(root: string, bundles: SignedBundle[], identity: string, profile: string): void {
  // Notarization asks for the hardened runtime and a timestamp.
  for (const { format, place } of bundles) signBundle(place.file, format, identity, ['--options', 'runtime', '--timestamp']);

  inWorkFolder(root, (folder) => {
    const content = join(folder, 'bundles');
    mkdirSync(content);
    for (const { place } of bundles) runTool('ditto', [place.file, join(content, basename(place.file))]);
    const archive = join(folder, 'bundles.zip');
    runTool('ditto', ['-c', '-k', content, archive]);
    const account = ['--keychain-profile', profile];
    const answer = runTool('xcrun', ['notarytool', 'submit', archive, ...account, '--wait', '--output-format', 'json']);
    const { id, status } = JSON.parse(answer) as { id: string; status: string };
    if (status !== 'Accepted')
      throw new Error(`Apple does not notarize the bundles: ${status}\n${runTool('xcrun', ['notarytool', 'log', id, ...account])}`);
  });
  for (const { place } of bundles) runTool('xcrun', ['stapler', 'staple', place.file]);
}

function signForWindows(root: string, bundles: SignedBundle[], command: string): void {
  inWorkFolder(root, (folder) => {
    const programs = bundles.flatMap(({ format, place }) => {
      const library = findLibrary(place.file, format);
      return [findProgram(place.file, format), ...(library === undefined ? [] : [library])];
    });
    for (const program of programs) {
      // A copy with a plain name, because the shell reads some characters of a plugin's name in its own way.
      const name = extname(program) === '.exe' ? 'plugin.exe' : 'plugin.dll';
      const copy = join(folder, name);
      cpSync(program, copy);
      const { status, stdout, stderr } = spawnSync(`${command} ${workFolder.replaceAll('/', '\\')}\\${name}`, {
        cwd: root,
        shell: true,
        encoding: 'utf8',
      });
      if (status !== 0) throw new Error(`REACT2AP_SIGN_COMMAND failed for ${program}\n${stdout}${stderr}`.trim());
      cpSync(copy, program);
    }
  });
}

function inWorkFolder(root: string, action: (folder: string) => void): void {
  const folder = join(root, workFolder);
  const remove = () => rmSync(folder, { recursive: true, force: true });
  remove();
  mkdirSync(folder, { recursive: true });
  try {
    action(folder);
  } finally {
    remove();
  }
}
