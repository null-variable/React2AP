// Makes the installer for Windows from the result of `react2ap build --json`, which it reads from the standard input.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
if (process.platform !== 'win32') fail('The installer for Windows can only be made on Windows');

const { ok, problems, warnings, bundles } = JSON.parse(readFileSync(0, 'utf8'));
for (const warning of warnings) console.error(`warning: ${warning}`);
if (!ok) fail(problems.map(({ code, message }) => `${code}: ${message}`).join('\n'));

const { plugin } = JSON.parse(readFileSync('.react2ap/graph.json', 'utf8'));
const fileOf = (wanted) => bundles.find(({ format }) => format === wanted).file;
const vst3 = fileOf('vst3');
const clap = dirname(fileOf('clap')); // The file belongs to the folder around it.
const app = fileOf('standalone');

const quote = (text) => `"${text.replaceAll('"', '""')}"`;
// Inno Setup takes a brace for the start of a constant.
const literal = (text) => quote(text.replaceAll('{', '{{'));
const settings = {
  Id: literal(plugin.id),
  Name: literal(plugin.name),
  Vendor: literal(plugin.vendor),
  Version: literal(plugin.version),
  Output: quote(dirname(vst3)),
  FileName: quote(`${basename(vst3, '.vst3')} ${plugin.version} Setup`),
  ClapSource: quote(clap),
  ClapName: literal(basename(clap)),
  Vst3Source: quote(vst3),
  Vst3Name: literal(basename(vst3)),
  AppSource: quote(dirname(app)),
  AppFile: literal(basename(app)),
  AppTitle: literal(basename(app, '.exe')),
  ...(plugin.ui ? { HasScreen: '1' } : {}),
};
const lines = Object.entries(settings).map(([name, value]) => `#define ${name} ${value}\n`);
writeFileSync('.react2ap/installer.iss', `\uFEFF${lines.join('')}`); // Without the mark, it is not read as UTF-8.

const places = [process.env['ProgramFiles(x86)'], process.env['ProgramFiles'], join(process.env['LOCALAPPDATA'] ?? '', 'Programs')];
const compiler = places.map((place) => join(place ?? '', 'Inno Setup 6', 'ISCC.exe')).find((file) => existsSync(file));
if (!compiler) fail('Inno Setup 6 is not installed. It is at https://jrsoftware.org/isinfo.php');
const { status } = spawnSync(compiler, ['/Qp', 'installer\\windows.iss'], { stdio: 'inherit' });
if (status !== 0) process.exit(status ?? 1);

if (process.argv.includes('--sign')) {
  // As `react2ap build --sign` does it for the plugin.
  const setup = join(dirname(vst3), `${basename(vst3, '.vst3')} ${plugin.version} Setup.exe`);
  const copy = '.react2ap\\setup.exe'; // The shell reads some characters of a plugin's name in its own way.
  copyFileSync(setup, copy);
  const signed = spawnSync(`${process.env['REACT2AP_SIGN_COMMAND']} ${copy}`, { shell: true, stdio: 'inherit' });
  if (signed.status !== 0) fail('The installer could not be signed');
  copyFileSync(copy, setup);
  rmSync(copy);
}
