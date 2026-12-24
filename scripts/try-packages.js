// Installs packed packages as a user does, with npm and with bun, and builds a plugin with them.
// usage: node scripts/try-packages.js <folder with the .tgz files>
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const source = resolve(process.argv[2]);
const packages = new Map();
for (const file of readdirSync(source).filter((name) => name.endsWith('.tgz'))) {
  const { status, stdout, stderr } = spawnSync('tar', ['-xzOf', file, 'package/package.json'], { cwd: source, encoding: 'utf8' });
  if (status !== 0) throw new Error(`Cannot read ${file}: ${stderr}`);
  const manifest = JSON.parse(stdout);
  packages.set(manifest.name, { file, manifest, data: readFileSync(join(source, file)) });
}

// A registry with these packages. It sends requests for all others to npm.
const server = createServer((request, response) => {
  const path = decodeURIComponent(request.url.slice(1));
  const packed = [...packages.values()].find(({ file }) => path === `files/${file}`);
  if (packed) return response.end(packed.data);
  const found = packages.get(path);
  if (!found) return response.writeHead(302, { location: `https://registry.npmjs.org${request.url}` }).end();
  const { file, manifest, data } = found;
  const hash = (name, encoding) => createHash(name).update(data).digest(encoding);
  const dist = {
    tarball: `${registry}files/${file}`,
    shasum: hash('sha1', 'hex'),
    integrity: `sha512-${hash('sha512', 'base64')}`,
  };
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify({
    name: manifest.name,
    'dist-tags': { latest: manifest.version },
    versions: { [manifest.version]: { ...manifest, dist } },
  }));
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const registry = `http://127.0.0.1:${server.address().port}/`;

const engine = { darwin: 'engine-darwin', win32: 'engine-win32-x64', linux: 'engine-linux-x64' }[process.platform];
const work = mkdtempSync(join(realpathSync.native(tmpdir()), 'react2ap-try-'));

/** Runs a command without blocking the registry, and returns what it prints. */
function run(command, cwd) {
  console.log(`> ${command}`);
  const env = {
    ...process.env,
    npm_config_registry: registry,
    npm_config_cache: join(work, 'npm-cache'),
    BUN_CONFIG_REGISTRY: registry,
    BUN_INSTALL_CACHE_DIR: join(work, 'bun-cache'),
  };
  delete env.REACT2AP_ENGINE;
  return new Promise((done, fail) => {
    // Through the shell, because npm is a script on Windows.
    const child = spawn(command, { cwd, env, shell: true, stdio: ['ignore', 'pipe', 'inherit'] });
    let output = '';
    child.stdout.on('data', (data) => (output += data));
    child.on('error', fail);
    child.on('close', (code) => (code === 0 ? done(output) : fail(new Error(`${command} exited with ${code}\n${output}`))));
  });
}

try {
  for (const [tool, create, execute] of [
    ['npm', 'npm create --yes react2ap my-plugin -- --vendor Test', 'npm exec --offline -- react2ap'],
    ['bun', 'bun create react2ap my-bun-plugin --vendor Test', 'bun --bun run react2ap'],
  ]) {
    await run(create, work);
    const project = join(work, tool === 'npm' ? 'my-plugin' : 'my-bun-plugin');
    await run(`${tool} install`, project);
    const engines = readdirSync(join(project, 'node_modules/@react2ap')).filter((name) => name.startsWith('engine-'));
    if (engines.join() !== (engine ?? '')) throw new Error(`${tool} installed the engines ${engines.join() || '(none)'}`);
    console.log(await run(`${execute} info`, project));
    await run(`${tool} run typecheck`, project);
    if (!engine) continue;
    const { bundles } = JSON.parse(await run(`${execute} build --json`, project));
    if (bundles.length === 0) throw new Error('There are no bundles');
    for (const { format, file } of bundles) {
      if (!existsSync(resolve(project, file))) throw new Error(`${file} is missing`);
      console.log(`${tool}: ${format} ${file}`);
    }
  }
} finally {
  server.close();
  server.closeAllConnections();
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
