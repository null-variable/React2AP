import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

export function readContract(path: string): unknown {
  return JSON.parse(readFileSync(join(coreFolder, 'contracts', path), 'utf8'));
}
