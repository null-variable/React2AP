import { expect, test } from 'bun:test';
import { readContract } from '../scripts/contracts.ts';
import type { Catalog } from '../src/cli/graph/catalog.ts';
import { serializeGraph } from '../src/cli/graph/check.ts';
import { compile } from '../src/cli/graph/compile.ts';
import { makeHostId } from '../src/cli/graph/identifiers.ts';
import { parseLock, serializeLock, type Lock } from '../src/cli/graph/lock.ts';
import type { Migration, PluginDeclaration } from '../src/core/index.ts';
import { chain, gain } from '../src/dsp/index.ts';
import { parameter } from '../src/parameters/index.ts';

const catalog = readContract('blocks.json') as Catalog;

function declare(ids: string[], rest: Partial<PluginDeclaration> = {}): PluginDeclaration {
  const level = parameter({ min: -24, max: 12, defaultValue: 0, unit: 'dB' });
  return {
    id: 'com.vendor.test',
    name: 'Test',
    vendor: 'Vendor',
    vendorCode: 'Vndr',
    version: '2.0.0',
    kind: 'effect',
    parameters: Object.fromEntries(ids.map((id) => [id, level])),
    processor: gain({ id: 'level' }),
    ...rest,
  };
}

const build = (declaration: PluginDeclaration, lock?: Lock, blocks = catalog) =>
  compile(declaration, blocks, '1.0.0', lock);
const codesOf = (result: { problems: { code: string }[] }) => result.problems.map(({ code }) => code);

/** The lock of a released version with these parameters. */
function release(ids: string[]): Lock {
  const { lock, problems } = build(declare(ids, { version: '1.0.0' }));
  expect(problems).toEqual([]);
  return lock;
}

function update(released: string[], ids: string[], ...migrations: Migration[]) {
  return build(declare(ids, { migrations }), release(released));
}

test('building again with the lock file changes neither file', () => {
  const declaration = declare(['b', 'a'], { processor: chain(gain({ id: 'y' }), gain({ id: 'x' })) });
  const first = build(declaration);
  const text = serializeLock(first.lock);
  const parsed = parseLock(text);
  if (!('lock' in parsed)) throw new Error(parsed.problem.message);
  expect(Object.keys(parsed.lock.parameters)).toEqual(['a', 'b', 'bypass']);
  expect(parsed.lock.blocks).toEqual({ input_main: 1, output_main: 1, x: 1, y: 1 });

  const second = build(declaration, parsed.lock);
  expect(second.problems).toEqual([]);
  expect(second.warnings).toEqual([]);
  expect(serializeGraph(second.graph)).toBe(serializeGraph(first.graph));
  expect(serializeLock(second.lock)).toBe(text);
});

test('a locked host id wins over the hash of the id', () => {
  const lock = release(['a']);
  lock.parameters['a'] = 7;
  const { graph, problems } = build(declare(['a', 'b']), lock);
  expect(problems).toEqual([]);
  expect(graph.parameters.map(({ hostId }) => hostId)).toEqual([makeHostId('bypass'), 7, makeHostId('b')]);
});

test('a renamed parameter takes over the host id, also over several steps', () => {
  const steps: Migration[] = [
    { before: '1.5.0', rename: { a: 'b' } },
    { before: '2.0.0', rename: { b: 'c' } },
  ];
  const { graph, lock, problems } = update(['a'], ['c'], ...steps);
  expect(problems).toEqual([]);
  expect(graph.parameters[1]!.hostId).toBe(makeHostId('a'));
  expect(lock.parameters).toMatchObject({ a: makeHostId('a'), c: makeHostId('a') });

  const next = build(declare(['c'], { migrations: steps }), lock);
  expect(next.problems).toEqual([]);
  expect(next.lock).toEqual(lock);
});

test('a parameter cannot disappear without a migration', () => {
  expect(codesOf(update(['a'], []))).toEqual(['E_LOCK']);
  expect(codesOf(update(['a'], [], { before: '2.0.0', rename: { a: 'b' } }))).toEqual(['E_LOCK']);

  const { lock, problems } = update(['a'], [], { before: '2.0.0', remove: ['a'] });
  expect(problems).toEqual([]);
  expect(lock.parameters['a']).toBe(makeHostId('a'));
});

test('migrations can only name parameters that were released', () => {
  const map = { x: { from: [0, 1], to: [0, 2] } } satisfies Extract<Migration, { map: unknown }>['map'];
  for (const migration of [
    { before: '2.0.0', rename: { x: 'a' } },
    { before: '2.0.0', map },
    { before: '2.0.0', remove: ['x'] },
  ])
    expect(codesOf(update(['a'], ['a'], migration))).toEqual(['E_MIGRATION']);
  expect(codesOf(update(['a'], ['a', 'x'], { before: '2.0.0', set: { x: 1 } }))).toEqual([]);
});

test('host ids are not used twice', () => {
  // Automation of a would move to a parameter that has its own.
  expect(codesOf(update(['a', 'b'], ['b'], { before: '2.0.0', rename: { a: 'b' } }))).toEqual(['E_HOST_ID']);
  // A new parameter under the old name.
  expect(codesOf(update(['a'], ['a', 'b'], { before: '2.0.0', rename: { a: 'b' } }))).toEqual(['E_HOST_ID']);
  // The number of a removed parameter.
  const lock = release(['a']);
  lock.parameters['a'] = makeHostId('b');
  const migrations: Migration[] = [{ before: '2.0.0', remove: ['a'] }];
  expect(codesOf(build(declare(['b'], { migrations }), lock))).toEqual(['E_HOST_ID']);
});

test('nodes keep their block version when the SDK has a newer one', () => {
  const newer = structuredClone(catalog);
  newer.blocks['gain']!.versions = [1, 2];
  const processor = chain(gain({ id: 'level' }), gain({ id: 'added' }));
  const versionsOf = ({ graph }: ReturnType<typeof build>) => graph.graph.nodes.slice(1, 3).map(({ version }) => version);
  const kept = build(declare([], { processor }), release([]), newer);
  expect(kept.problems).toEqual([]);
  expect(versionsOf(kept)).toEqual([1, 2]);
  expect(kept.lock.blocks).toMatchObject({ level: 1, added: 2 });

  const chosen = chain(gain({ id: 'level', version: 2 }), gain({ id: 'added' }));
  expect(versionsOf(build(declare([], { processor: chosen }), kept.lock, newer))).toEqual([2, 2]);
});

test('the format identifiers of the first build stay', () => {
  const lock = release([]);
  const { graph, problems, warnings } = build(declare([], { pluginCode: 'Abcd', vendorCode: 'Othr' }), lock);
  expect(problems).toEqual([]);
  expect(graph.plugin.formats).toEqual(lock.formats);
  expect(warnings).toHaveLength(2);

  expect(codesOf(build(declare([], { id: 'com.vendor.other' }), lock))).toEqual(['E_LOCK']);
  const buses: PluginDeclaration['buses'] = [
    { id: 'main', direction: 'in', kind: 'audio' },
    { id: 'notes', direction: 'in', kind: 'midi' },
    { id: 'main', direction: 'out', kind: 'audio' },
  ];
  expect(codesOf(build(declare([], { buses }), lock))).toEqual(['E_LOCK']);
});

test('a damaged lock file is refused', () => {
  const lock = release(['a']);
  const pathOf = (text: string) => {
    const result = parseLock(text);
    if ('lock' in result) return undefined;
    expect(result.problem.code).toBe('E_LOCK');
    return result.problem.path;
  };
  expect(pathOf(`<<<<<<< HEAD\n${serializeLock(lock)}`)).toBe('');
  expect(pathOf('[]')).toBe('');
  expect(pathOf(JSON.stringify({ ...lock, blocks: undefined }))).toBe('blocks');
  expect(pathOf(JSON.stringify({ ...lock, extra: 1 }))).toBe('extra');
  expect(pathOf(JSON.stringify({ ...lock, parameters: { a: -1 } }))).toBe('parameters.a');
  expect(pathOf(JSON.stringify({ ...lock, parameters: { 'not an id': 1 } }))).toBe('parameters.not an id');
  expect(pathOf(JSON.stringify({ ...lock, blocks: { level: 0 } }))).toBe('blocks.level');
});
