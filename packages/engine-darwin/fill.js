// Copies the engine into this package. It is made in the checkout of React2AP-core by
// `cmake --preset package && cmake --build --preset package`.
import { cpSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const folder = fileURLToPath(new URL('.', import.meta.url));
const core = process.env['REACT2AP_CORE'] ?? join(folder, '../../../React2AP-core');
const built = join(core, 'build/package/package');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

const { version, files } = readJson(join(folder, 'package.json'));
const { engine } = readJson(join(built, 'contracts/versions.json'));
if (engine !== version) throw new Error(`The engine is version ${engine}, but this package is ${version}`);

for (const name of files) {
  rmSync(join(folder, name), { recursive: true, force: true });
  cpSync(join(built, name), join(folder, name), { recursive: true });
}
