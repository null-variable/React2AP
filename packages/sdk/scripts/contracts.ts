import { cpSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The checkout of React2AP-core, next to this repository unless REACT2AP_CORE says otherwise. */
export const coreFolder =
  process.env['REACT2AP_CORE'] ?? fileURLToPath(new URL('../../../../React2AP-core', import.meta.url));

/** Made in the checkout by `cmake --preset release && cmake --build --preset release --target react2ap_runner`. */
export const runnerFile = join(
  coreFolder,
  'build/release',
  process.platform === 'win32' ? 'react2ap_runner.exe' : 'react2ap_runner',
);

/** Gives the folder `engine` the prebuilt plugins of the checkout, as an engine package has them. */
export function linkPlugins(engine: string): void {
  const built = join(coreFolder, 'build/release');
  const plugins = join(engine, 'plugins');
  if (process.platform === 'darwin') return symlinkSync(built, plugins);
  // The build keeps the app elsewhere.
  mkdirSync(plugins);
  for (const file of ['React2AP.clap', 'React2AP.vst3', process.platform === 'win32' ? 'standalone/React2AP.exe' : 'standalone/React2AP'])
    cpSync(join(built, file), join(plugins, basename(file)), { recursive: true });
}

export function readContract(path: string): unknown {
  return JSON.parse(readFileSync(join(coreFolder, 'contracts', path), 'utf8'));
}
