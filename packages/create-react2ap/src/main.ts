#!/usr/bin/env node
// Exit codes: 0 done, 1 the folder cannot be used, 2 wrong usage, 3 internal error.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const usage = `usage: create-react2ap [folder] [options]

Makes a plugin project in a new or empty folder.

options:
  --template <name>  effect, instrument or midi, effect by default
  --name <text>      the name that hosts show, made from the folder's name by default
  --vendor <text>    who makes the plugin
  --help             print this text
`;

const templates = ['effect', 'instrument', 'midi'];

/** Lowercase letters, digits and single dashes, as ids and package names allow. */
const slug = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const titleOf = (text: string) => text.replace(/[-_\s]+/g, ' ').trim().replace(/(^| )\p{Ll}/gu, (start) => start.toUpperCase());

/** Four letters, of which Audio Units need one to be uppercase. */
function vendorCodeOf(vendor: string): string {
  const letters = slug(vendor).replace(/[^a-z]/g, '').slice(0, 4).padEnd(4, 'x');
  return letters[0]!.toUpperCase() + letters.slice(1);
}

const quote = (text: string) => `'${text.replace(/[\\']/g, '\\$&')}'`;

function writeProject(folder: string, template: string, name: string, vendor: string): void {
  mkdirSync(folder, { recursive: true });
  for (const part of ['shared', template])
    cpSync(fileURLToPath(new URL(`./templates/${part}`, import.meta.url)), folder, { recursive: true });
  // npm leaves files with the real name out of packages.
  renameSync(join(folder, '_gitignore'), join(folder, '.gitignore'));

  const packageName = slug(basename(folder)) || 'my-plugin';
  const packageFile = join(folder, 'package.json');
  const manifest = JSON.parse(readFileSync(packageFile, 'utf8'));
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  manifest.name = packageName;
  // Both packages are released together.
  manifest.dependencies['@react2ap/sdk'] = `^${version}`;
  writeFileSync(packageFile, `${JSON.stringify(manifest, null, 2)}\n`);

  const values = {
    id: `com.${slug(vendor) || 'example'}.${slug(name) || packageName}`,
    name,
    vendor,
    vendorCode: vendorCodeOf(vendor),
  };
  const configFile = join(folder, 'plugin.config.ts');
  let config = readFileSync(configFile, 'utf8');
  for (const [key, value] of Object.entries(values))
    config = config.replace(new RegExp(`^  ${key}: '.*',$`, 'm'), () => `  ${key}: ${quote(value)},`);
  writeFileSync(configFile, config);
}

async function run(args: string[]): Promise<number> {
  const failUsage = (message: string) => {
    console.error(`${message}\n\n${usage}`);
    return 2;
  };
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        template: { type: 'string' },
        name: { type: 'string' },
        vendor: { type: 'string' },
        help: { type: 'boolean' },
      },
    });
  } catch (error) {
    return failUsage((error as Error).message);
  }
  const { positionals, values } = parsed;
  if (values.help) {
    console.log(usage);
    return 0;
  }
  if (positionals.length > 1) return failUsage('There can be only one folder');

  let [target] = positionals;
  let { template, vendor } = values;
  if (
    process.stdin.isTTY &&
    process.stdout.isTTY &&
    (target === undefined || template === undefined || vendor === undefined)
  ) {
    const input = createInterface({ input: process.stdin, output: process.stdout });
    target ??= (await input.question('Folder (my-plugin): ')).trim() || 'my-plugin';
    template ??= (await input.question(`Template, ${templates.join(', ')} (effect): `)).trim() || 'effect';
    vendor ??= (await input.question('Vendor (Example): ')).trim() || 'Example';
    input.close();
  }
  if (!target) return failUsage('The folder is missing');
  template ??= 'effect';
  if (!templates.includes(template)) return failUsage(`There is no template ${template}`);
  vendor = (vendor ?? 'Example').trim();
  const folder = resolve(target);
  const name = (values.name ?? (titleOf(basename(folder)) || 'My Plugin')).trim();
  for (const [option, text] of Object.entries({ name, vendor }))
    if (text === '' || /\p{Cc}/u.test(text)) return failUsage(`--${option} has to be a line of text`);

  if (existsSync(folder) && (!statSync(folder).isDirectory() || readdirSync(folder).some((file) => file !== '.git'))) {
    console.error(`${folder} is not empty`);
    return 1;
  }
  writeProject(folder, template, name, vendor);

  const tool = process.env['npm_config_user_agent']?.startsWith('bun') ? 'bun' : 'npm';
  const path = relative(process.cwd(), folder);
  const steps = [...(path === '' ? [] : [`cd ${/^[\w./\\-]+$/.test(path) ? path : `"${path}"`}`]), `${tool} install`, `${tool} run dev`];
  console.log(`Made ${name} in ${folder}\n\nNext:\n${steps.map((step) => `  ${step}`).join('\n')}`);
  return 0;
}

try {
  process.exitCode = await run(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 3;
}
