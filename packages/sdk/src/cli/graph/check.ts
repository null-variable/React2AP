// The same rules, codes and paths as the engine's src/engine/graph.cpp. Change both together.
import { lookUp, type BlockSpec, type Catalog, type SettingSpec } from './catalog.ts';
import { checkConnections, maxGraphNodes } from './connections.ts';
import type { Graph, Problem } from './graph.ts';

const maxFileBytes = 4 * 1024 * 1024;
const maxParameters = 2048;

const units = ['Hz', 'dB', 'ms', 's', '%', 'semitones', 'cents', 'ratio', 'samples', 'bpm'];

type Fields = Record<string, unknown>;
type SettingForm = 'const' | 'param' | 'beats' | 'resource';

const bypassSpec: SettingSpec = { kind: 'bool', accepts: ['const', 'param'] };

/** The text of the file. The same graph always gives the same bytes. */
export function serializeGraph(graph: Graph): string {
  return `${JSON.stringify(graph, null, 2)}\n`;
}

/** Finds everything the engine would refuse in the contents of a `graph.json`. */
export function checkGraph(graph: unknown, catalog: Catalog): Problem[] {
  return new Checker(catalog).run(graph);
}

export function isIdentifier(text: string): boolean {
  return /^[a-z][a-zA-Z0-9_]{0,63}$/.test(text);
}

function isSemver(text: string): boolean {
  return (
    text.length <= 256 &&
    /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.test(text)
  );
}

function isLaterVersion(a: string, b: string): boolean {
  const numbers = (text: string) => text.split(/[-+]/)[0]!.split('.').map(Number);
  const [left, right] = [numbers(a), numbers(b)];
  const different = left.findIndex((number, index) => number !== right[index]);
  return different >= 0 && left[different]! > right[different]!;
}

function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isInsideBundle(path: string): boolean {
  return !path.startsWith('/') && !/[\\:]/.test(path) && !`/${path}/`.includes('/../');
}

function isAuCode(code: string): boolean {
  return /^[ -~]{4}$/.test(code);
}

function isTime(unit: unknown): boolean {
  return unit === 'ms' || unit === 's';
}

class Checker {
  private readonly problems: Problem[] = [];
  private readonly parameters = new Map<string, Fields>();
  private readonly resources = new Map<string, unknown>();
  private readonly buses: Fields[] = [];
  private readonly nodeIds = new Set<string>();
  private nodeCount = 0;
  private readonly catalog: Catalog;

  constructor(catalog: Catalog) {
    this.catalog = catalog;
  }

  run(root: unknown): Problem[] {
    if (!isObject(root)) {
      this.fail('E_SCHEMA', '', 'Expected an object');
      return this.problems;
    }
    if (root['irVersion'] !== '1.0') {
      this.fail('E_VERSION', 'irVersion', 'This engine reads graph format 1.0');
      return this.problems;
    }
    this.checkRoot(root);
    // These look nodes and settings up freely, so they only run on a sound graph.
    if (this.problems.length === 0) {
      const graph = root as unknown as Graph;
      if (Buffer.byteLength(serializeGraph(graph)) > maxFileBytes)
        this.fail('E_SCHEMA', '', 'The file is larger than 4 MB');
      else this.problems.push(...checkConnections(graph, this.catalog));
    }
    return this.problems;
  }

  private fail(code: string, path: string, message: string): void {
    this.problems.push({ code, path, message });
  }

  // ---- Field access. Each reader reports a wrong type and returns undefined.

  private hasFields(value: unknown, path: string, required: string[], optional: string[] = []): value is Fields {
    if (!isObject(value)) {
      this.fail('E_SCHEMA', path, 'Expected an object');
      return false;
    }
    const before = this.problems.length;
    const prefix = path === '' ? '' : `${path}.`;
    for (const name of required)
      if (!Object.hasOwn(value, name)) this.fail('E_SCHEMA', prefix + name, 'Missing field');
    for (const name of Object.keys(value))
      if (!required.includes(name) && !optional.includes(name)) this.fail('E_SCHEMA', prefix + name, 'Unknown field');
    return this.problems.length === before;
  }

  private readString(value: unknown, path: string): string | undefined {
    if (typeof value === 'string' && value !== '') return value;
    this.fail('E_SCHEMA', path, value === '' ? 'Must not be empty' : 'Expected a string');
    return undefined;
  }

  private readIdentifier(value: unknown, path: string): string | undefined {
    const text = this.readString(value, path);
    if (text === undefined || isIdentifier(text)) return text;
    this.fail('E_SCHEMA', path, `Not a valid id: ${text}`);
    return undefined;
  }

  private readBool(value: unknown, path: string): boolean | undefined {
    if (typeof value === 'boolean') return value;
    this.fail('E_SCHEMA', path, 'Expected true or false');
    return undefined;
  }

  private readNumber(value: unknown, path: string): number | undefined {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    this.fail('E_SCHEMA', path, 'Expected a finite number');
    return undefined;
  }

  private readInt(value: unknown, path: string): number | undefined {
    if (typeof value === 'number' && Number.isInteger(value) && Math.abs(value) <= 2147483647) return value;
    this.fail('E_SCHEMA', path, 'Expected an integer');
    return undefined;
  }

  private readPair(value: unknown, path: string): [number, number] | undefined {
    if (Array.isArray(value) && value.length === 2 && value.every((item) => Number.isFinite(item)))
      return [value[0], value[1]];
    this.fail('E_SCHEMA', path, 'Expected two numbers');
    return undefined;
  }

  private readOption<T extends string>(value: unknown, path: string, options: readonly T[]): T | undefined {
    const found = options.find((option) => option === value);
    if (found === undefined) this.fail('E_SCHEMA', path, 'Not one of the allowed values');
    return found;
  }

  private forEachItem(value: unknown, path: string, visit: (item: unknown, at: string) => void): void {
    if (Array.isArray(value)) value.forEach((item, index) => visit(item, `${path}[${index}]`));
    else this.fail('E_SCHEMA', path, 'Expected an array');
  }

  private forEachMember(value: unknown, path: string, visit: (name: string, item: unknown, at: string) => void): void {
    if (isObject(value)) for (const [name, item] of Object.entries(value)) visit(name, item, `${path}.${name}`);
    else this.fail('E_SCHEMA', path, 'Expected an object');
  }

  // ---- Document

  private checkRoot(root: Fields): void {
    const required = ['irVersion', 'plugin', 'buses', 'parameters', 'graph'];
    if (!this.hasFields(root, '', required, ['subgraphs', 'streams', 'migrations'])) return;
    this.checkPlugin(root['plugin'], 'plugin');
    const plugin = isObject(root['plugin']) ? root['plugin'] : {};
    this.checkBuses(root['buses'], 'buses', plugin['kind']);
    this.checkAuType(plugin);
    this.checkParameters(root['parameters'], 'parameters');

    const top = root['graph'];
    if (!this.hasFields(top, 'graph', ['nodes', 'edges', 'resources'])) return;
    this.checkResources(top['resources'], 'graph.resources');
    this.checkNodes(top['nodes'], 'graph.nodes', false);
    this.checkEdges(top['edges'], 'graph.edges');
    if (Object.hasOwn(root, 'subgraphs')) this.checkSubgraphs(root['subgraphs'], 'subgraphs');
    if (Object.hasOwn(root, 'streams')) this.checkStreams(root['streams'], 'streams');
    if (Object.hasOwn(root, 'migrations'))
      this.checkMigrations(root['migrations'], 'migrations', plugin['version']);
  }

  private checkPlugin(value: unknown, path: string): void {
    const fields = ['id', 'name', 'vendor', 'version', 'kind', 'sdkVersion', 'formats', 'ui'];
    if (!this.hasFields(value, path, fields)) return;
    const id = this.readString(value['id'], `${path}.id`);
    if (id !== undefined && (id.length > 256 || !/^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(id)))
      this.fail('E_SCHEMA', `${path}.id`, 'Expected a reverse domain name such as com.vendor.plugin');
    this.readString(value['name'], `${path}.name`);
    this.readString(value['vendor'], `${path}.vendor`);
    const version = this.readString(value['version'], `${path}.version`);
    if (version !== undefined && !isSemver(version))
      this.fail('E_SCHEMA', `${path}.version`, 'Expected a semver version');
    this.readString(value['sdkVersion'], `${path}.sdkVersion`);
    this.readOption(value['kind'], `${path}.kind`, ['effect', 'instrument', 'midi']);
    this.checkFormats(value['formats'], `${path}.formats`, id);
    if (value['ui'] !== null) this.checkUi(value['ui'], `${path}.ui`);
  }

  private checkFormats(value: unknown, path: string, pluginId: string | undefined): void {
    if (!this.hasFields(value, path, ['clap', 'vst3', 'au'])) return;
    const { clap, vst3, au } = value;
    if (this.hasFields(clap, `${path}.clap`, ['id']) && this.readString(clap['id'], `${path}.clap.id`) !== pluginId)
      this.fail('E_SCHEMA', `${path}.clap.id`, 'Must equal plugin.id');
    if (this.hasFields(vst3, `${path}.vst3`, ['classId'])) {
      const classId = this.readString(vst3['classId'], `${path}.vst3.classId`);
      if (!/^[0-9A-F]{32}$/.test(classId ?? ''))
        this.fail('E_SCHEMA', `${path}.vst3.classId`, 'Expected 32 uppercase hex digits');
    }
    if (!this.hasFields(au, `${path}.au`, ['type', 'subtype', 'manufacturer'])) return;
    this.readString(au['type'], `${path}.au.type`);
    const subtype = this.readString(au['subtype'], `${path}.au.subtype`) ?? '';
    const manufacturer = this.readString(au['manufacturer'], `${path}.au.manufacturer`) ?? '';
    if (!isAuCode(subtype)) this.fail('E_AU_CODE', `${path}.au.subtype`, 'Expected 4 ASCII characters');
    if (!isAuCode(manufacturer) || !/[A-Z]/.test(manufacturer))
      this.fail('E_AU_CODE', `${path}.au.manufacturer`, 'Expected 4 ASCII characters with an uppercase letter');
  }

  // Hosts send MIDI to an effect only when its type is aumf.
  private checkAuType(plugin: Fields): void {
    const formats = plugin['formats'];
    const au = isObject(formats) ? formats['au'] : undefined;
    const type = isObject(au) ? au['type'] : undefined;
    if (typeof type !== 'string' || type === '') return; // Reported already.
    const takesMidi = this.buses.some((bus) => bus['direction'] === 'in' && bus['kind'] === 'midi');
    const expected = makeAuType(plugin['kind'], takesMidi);
    if (type !== expected) this.fail('E_SCHEMA', 'plugin.formats.au.type', `Expected ${expected}`);
  }

  private checkUi(value: unknown, path: string): void {
    if (!this.hasFields(value, path, ['width', 'height', 'resizable', 'aspectRatio'])) return;
    const width = this.readInt(value['width'], `${path}.width`) ?? 1;
    const height = this.readInt(value['height'], `${path}.height`) ?? 1;
    if (width <= 0 || height <= 0) this.fail('E_SCHEMA', path, 'The size must be positive');
    this.readBool(value['resizable'], `${path}.resizable`);
    if (value['aspectRatio'] === null) return;
    const ratio = this.readPair(value['aspectRatio'], `${path}.aspectRatio`);
    if (ratio && (ratio[0] <= 0 || ratio[1] <= 0))
      this.fail('E_SCHEMA', `${path}.aspectRatio`, 'Both numbers must be positive');
  }

  private checkBuses(value: unknown, path: string, pluginKind: unknown): void {
    this.forEachItem(value, path, (item, at) => {
      if (!this.hasFields(item, at, ['id', 'direction', 'kind', 'main'], ['channels'])) return;
      const id = this.readIdentifier(item['id'], `${at}.id`);
      // Like the engine, goes on with the first option after a wrong one.
      const direction = this.readOption(item['direction'], `${at}.direction`, ['in', 'out']) ?? 'in';
      const kind = this.readOption(item['kind'], `${at}.kind`, ['audio', 'midi']) ?? 'audio';
      this.readBool(item['main'], `${at}.main`);
      const hasChannels = Object.hasOwn(item, 'channels');
      if (kind === 'midi') {
        if (hasChannels) this.fail('E_SCHEMA', `${at}.channels`, 'Only audio buses have channels');
      } else {
        const channels = hasChannels ? this.readInt(item['channels'], `${at}.channels`) : undefined;
        if (channels !== 1 && channels !== 2) this.fail('E_SCHEMA', `${at}.channels`, 'Expected 1 or 2');
      }
      if (this.buses.some((bus) => bus['direction'] === direction && bus['id'] === id))
        this.fail('E_DUPLICATE_ID', `${at}.id`, `Duplicate bus id: ${id}`);
      this.buses.push({ ...item, direction, kind });
    });

    const count = (direction: string, kind: string, mainOnly = false) =>
      this.buses.filter(
        (bus) => bus['direction'] === direction && bus['kind'] === kind && (bus['main'] === true || !mainOnly),
      ).length;
    const require = (ok: boolean, message: string) => {
      if (!ok) this.fail('E_BUS', path, message);
    };
    require(count('in', 'audio') === 0 || count('in', 'audio', true) === 1, 'Expected exactly one main audio input');
    require(count('out', 'audio') === 0 || count('out', 'audio', true) === 1, 'Expected exactly one main audio output');
    if (pluginKind === 'instrument') {
      require(count('in', 'midi') > 0, 'An instrument needs a MIDI input');
      require(count('out', 'audio') > 0, 'An instrument needs an audio output');
    } else if (pluginKind === 'midi') {
      require(count('in', 'midi') === 1, 'A MIDI plugin needs one MIDI input');
      require(count('out', 'midi') === 1, 'A MIDI plugin needs one MIDI output');
    } else {
      require(count('in', 'audio') > 0, 'An effect needs an audio input');
      require(count('out', 'audio') > 0, 'An effect needs an audio output');
    }
  }

  // ---- Parameters

  private checkParameters(value: unknown, path: string): void {
    if (Array.isArray(value) && value.length > maxParameters)
      return this.fail('E_SCHEMA', path, 'More than 2048 parameters');
    const hostIds = new Set<unknown>();
    let hasBypass = false;
    this.forEachItem(value, path, (declared, at) => {
      const item = this.checkParameter(declared, at);
      if (!item) return;
      const id = String(item['id']);
      if (this.parameters.has(id)) this.fail('E_DUPLICATE_ID', `${at}.id`, `Duplicate parameter id: ${id}`);
      else this.parameters.set(id, item);
      if (hostIds.has(item['hostId'])) this.fail('E_HOST_ID', `${at}.hostId`, 'Duplicate hostId');
      hostIds.add(item['hostId']);
      if (Array.isArray(item['flags']) && item['flags'].includes('bypass')) {
        if (hasBypass) this.fail('E_SCHEMA', `${at}.flags`, 'Only one parameter can be the bypass');
        hasBypass = true;
      }
    });
  }

  // Returns the parameter as the engine understands it, or nothing when its fields cannot be read at all.
  private checkParameter(value: unknown, path: string): Fields | undefined {
    if (!isObject(value) || !Object.hasOwn(value, 'type')) {
      this.fail('E_SCHEMA', path, 'Expected an object with a type');
      return undefined;
    }
    const type = this.readOption(value['type'], `${path}.type`, ['float', 'int', 'bool', 'choice']) ?? 'float';
    const fields = ['id', 'hostId', 'type', 'name', 'group', 'automatable', 'flags', 'default'];
    if (type === 'float' || type === 'int') fields.push('unit', 'min', 'max');
    if (type === 'float') fields.push('scale', 'step', 'smoothingMs');
    if (type === 'choice') fields.push('options');
    if (!this.hasFields(value, path, fields)) return undefined;

    this.readIdentifier(value['id'], `${path}.id`);
    this.readString(value['name'], `${path}.name`);
    if (value['group'] !== null) this.readString(value['group'], `${path}.group`);
    this.readBool(value['automatable'], `${path}.automatable`);
    const hostId = value['hostId'];
    if (typeof hostId !== 'number' || !Number.isInteger(hostId) || hostId < 0 || hostId > 2147483647)
      this.fail('E_HOST_ID', `${path}.hostId`, 'Expected an integer from 0 to 2147483647');
    let isBypass = false;
    this.forEachItem(value['flags'], `${path}.flags`, (flag, at) => {
      if ((this.readOption(flag, at, ['bypass', 'latency']) ?? 'bypass') === 'bypass') isBypass = true;
    });
    if (isBypass && type !== 'bool') this.fail('E_SCHEMA', `${path}.flags`, 'The bypass must be a bool');

    if (type === 'bool') this.readBool(value['default'], `${path}.default`);
    else if (type === 'choice') this.checkChoiceParameter(value, path);
    else this.checkNumberParameter(value, path, type);
    const unit = typeof value['unit'] === 'string' && value['unit'] !== '' ? value['unit'] : null;
    return { ...value, type, unit, automatable: value['automatable'] === true, flags: isBypass ? ['bypass'] : [] };
  }

  private checkChoiceParameter(value: Fields, path: string): void {
    const options: string[] = [];
    this.forEachItem(value['options'], `${path}.options`, (option, at) => {
      const text = this.readString(option, at) ?? '';
      if (options.includes(text)) this.fail('E_SCHEMA', at, 'Duplicate option');
      options.push(text);
    });
    if (options.length === 0) return this.fail('E_SCHEMA', `${path}.options`, 'Expected at least one option');
    const text = this.readString(value['default'], `${path}.default`) ?? '';
    if (!options.includes(text)) this.fail('E_RANGE', `${path}.default`, 'Not one of the options');
  }

  private checkNumberParameter(value: Fields, path: string, type: 'float' | 'int'): void {
    const unit = value['unit'] === null ? undefined : this.readString(value['unit'], `${path}.unit`);
    if (unit !== undefined && !units.includes(unit)) this.fail('E_SCHEMA', `${path}.unit`, `Unknown unit: ${unit}`);
    const read = (name: string) =>
      type === 'int' ? this.readInt(value[name], `${path}.${name}`) : this.readNumber(value[name], `${path}.${name}`);
    const [min, max, initial] = [read('min'), read('max'), read('default')];
    if (min === undefined || max === undefined || initial === undefined) return;
    if (min >= max) return this.fail('E_RANGE', `${path}.min`, 'min must be less than max');
    if (initial < min || initial > max)
      this.fail('E_RANGE', `${path}.default`, 'The default is outside min and max');
    if (type === 'int') return;

    if (value['step'] !== null && (this.readNumber(value['step'], `${path}.step`) ?? 1) <= 0)
      this.fail('E_SCHEMA', `${path}.step`, 'Expected null or a positive number');
    if ((this.readNumber(value['smoothingMs'], `${path}.smoothingMs`) ?? 0) < 0)
      this.fail('E_SCHEMA', `${path}.smoothingMs`, 'Must not be negative');
    this.checkScale(value['scale'], `${path}.scale`, min, max);
  }

  private checkScale(value: unknown, path: string, min: number, max: number): void {
    if (!this.hasFields(value, path, ['kind'], ['center'])) return;
    const kind = this.readOption(value['kind'], `${path}.kind`, ['linear', 'log', 'skew']);
    if (Object.hasOwn(value, 'center') !== (kind === 'skew'))
      return this.fail('E_SCHEMA', `${path}.center`, 'A skew scale, and no other, has a center');
    if (kind === 'skew') {
      const center = this.readNumber(value['center'], `${path}.center`);
      if (center !== undefined && (center <= min || center >= max))
        this.fail('E_RANGE', `${path}.center`, 'The center must be between min and max');
    }
    if (kind === 'log' && min <= 0) this.fail('E_RANGE', path, 'A log scale needs min above 0');
  }

  // ---- Graph contents

  private checkResources(value: unknown, path: string): void {
    this.forEachItem(value, path, (item, at) => {
      if (!this.hasFields(item, at, ['id', 'kind', 'default', 'userSelectable'])) return;
      const id = this.readIdentifier(item['id'], `${at}.id`) ?? '';
      const kind = this.readOption(item['kind'], `${at}.kind`, ['impulse', 'sample', 'wavetable']) ?? 'impulse';
      if (item['default'] !== null) {
        const file = this.readString(item['default'], `${at}.default`) ?? '';
        if (file === '' || !isInsideBundle(file))
          this.fail('E_SCHEMA', `${at}.default`, 'Expected a relative path inside the bundle');
      }
      this.readBool(item['userSelectable'], `${at}.userSelectable`);
      if (this.resources.has(id)) this.fail('E_DUPLICATE_ID', `${at}.id`, `Duplicate resource id: ${id}`);
      else this.resources.set(id, kind);
    });
  }

  private checkSubgraphs(value: unknown, path: string): void {
    const ids = new Set<string>();
    this.forEachItem(value, path, (item, at) => {
      if (!this.hasFields(item, at, ['id', 'nodes', 'edges'])) return;
      const id = this.readIdentifier(item['id'], `${at}.id`) ?? '';
      this.checkNodes(item['nodes'], `${at}.nodes`, true);
      this.checkEdges(item['edges'], `${at}.edges`);
      if (ids.has(id)) this.fail('E_DUPLICATE_ID', `${at}.id`, `Duplicate subgraph id: ${id}`);
      ids.add(id);
    });
  }

  private checkEdges(value: unknown, path: string): void {
    this.forEachItem(value, path, (item, at) => {
      if (!this.hasFields(item, at, ['from', 'to'])) return;
      for (const end of ['from', 'to']) {
        const text = this.readString(item[end], `${at}.${end}`) ?? '';
        const [node, port, ...rest] = text.split(':');
        if (rest.length > 0 || !isIdentifier(node ?? '') || !isIdentifier(port ?? ''))
          this.fail('E_SCHEMA', `${at}.${end}`, 'Expected "node:port"');
      }
    });
  }

  private checkNodes(value: unknown, path: string, inSubgraph: boolean): void {
    if (Array.isArray(value) && (this.nodeCount += value.length) > maxGraphNodes)
      return this.fail('E_SCHEMA', path, 'More than 4096 nodes');
    const usedBuses = new Set<string>();
    this.forEachItem(value, path, (item, at) => {
      if (!this.hasFields(item, at, ['id', 'type', 'version', 'bypass', 'settings'])) return;
      const id = this.readIdentifier(item['id'], `${at}.id`) ?? '';
      if (id === 'sub_in' || id === 'sub_out') this.fail('E_SCHEMA', `${at}.id`, 'Reserved node id');
      // Streams name nodes without a scope, so ids are unique across subgraphs too.
      if (this.nodeIds.has(id)) this.fail('E_DUPLICATE_ID', `${at}.id`, `Duplicate node id: ${id}`);
      this.nodeIds.add(id);
      const type = this.readString(item['type'], `${at}.type`) ?? '';
      const version = this.readInt(item['version'], `${at}.version`) ?? 0;

      const block = lookUp(this.catalog.blocks, type);
      if (!block) return this.fail('E_UNKNOWN_BLOCK', `${at}.type`, `Unknown block: ${type}`);
      if (!block.versions.includes(version))
        return this.fail('E_UNKNOWN_BLOCK', `${at}.version`, 'This engine does not have that block version');

      if (item['bypass'] !== null) this.checkSetting(item['bypass'], `${at}.bypass`, 'bypass', bypassSpec, 0);
      this.checkSettings(item['settings'], `${at}.settings`, type, block);
      if (type === 'busIn' || type === 'busOut') this.checkBusNode(item, at, inSubgraph, usedBuses);
    });
  }

  private checkBusNode(node: Fields, path: string, inSubgraph: boolean, usedBuses: Set<string>): void {
    if (inSubgraph) return this.fail('E_BUS', path, 'Bus nodes belong in the top-level graph');
    const setting = isObject(node['settings']) ? node['settings']['bus'] : undefined;
    const id = isObject(setting) ? setting['const'] : undefined;
    if (typeof id !== 'string' || !isIdentifier(id)) return; // Reported already.
    const direction = node['type'] === 'busIn' ? 'in' : 'out';
    if (!this.buses.some((bus) => bus['direction'] === direction && bus['id'] === id))
      return this.fail('E_BUS', `${path}.settings.bus`, `No such bus: ${id}`);
    const key = `${direction}:${id}`;
    if (usedBuses.has(key)) this.fail('E_BUS', path, 'This bus already has a node');
    usedBuses.add(key);
  }

  // ---- Settings

  private checkSettings(value: unknown, path: string, type: string, block: BlockSpec): void {
    if (!isObject(value)) return this.fail('E_SCHEMA', path, 'Expected an object');

    // The count decides which numbered settings exist, so it is read first.
    let count = 0;
    const countName = block.countSetting;
    if (countName !== undefined) {
      const spec = block.settings[countName]!;
      count = Number(spec.default);
      if (Object.hasOwn(value, countName)) {
        const setting = value[countName];
        if (!this.checkSetting(setting, `${path}.${countName}`, countName, spec, 0)) return;
        count = Number((setting as Fields)['const']);
      }
    }

    const valid = new Set<string>();
    this.forEachMember(value, path, (name, setting, at) => {
      if (name === countName) return;
      const spec = lookUp(block.settings, name);
      if (!spec || (spec.minCount ?? 0) > count)
        return this.fail('E_UNKNOWN_SETTING', at, `${type} has no setting ${name}`);
      if (this.checkSetting(setting, at, name, spec, count)) valid.add(name);
    });
    for (const [name, spec] of Object.entries(block.settings))
      if (spec.default === undefined && !Object.hasOwn(value, name))
        this.fail('E_SCHEMA', `${path}.${name}`, 'Missing setting');

    // A reported delay is part of the plugin latency, which cannot change while running.
    if (type === 'delaySamples' && valid.has('samples')) {
      const { report, samples } = value;
      if (isObject(report) && report['const'] === true && isObject(samples) && !Object.hasOwn(samples, 'const'))
        this.fail('E_LATENCY_PARAM', `${path}.samples`, 'A reported delay must be constant');
    }
  }

  // `count` is the value of the block's count setting, or 0 when it has none.
  private checkSetting(value: unknown, path: string, name: string, spec: SettingSpec, count: number): boolean {
    const before = this.problems.length;
    this.readSetting(value, path, name, spec, count);
    return this.problems.length === before;
  }

  private readSetting(value: unknown, path: string, name: string, spec: SettingSpec, count: number): void {
    if (!isObject(value)) return this.fail('E_SCHEMA', path, 'Expected a setting value object');
    const form = (['const', 'param', 'beats', 'resource'] as const).find((key) => Object.hasOwn(value, key));
    if (form !== undefined) {
      if (!this.hasFields(value, path, [form]) || !this.accepts(form, path, name, spec)) return;
      const at = `${path}.${form}`;
      if (form === 'const') this.checkConst(value[form], at, name, spec, count);
      else if (form === 'param') this.checkParameterUse(value[form], at, name, spec, count);
      else if (form === 'beats') this.checkBeats(value[form], at);
      else this.checkResourceUse(value[form], at);
    } else if (Object.hasOwn(value, 'mod')) {
      if (spec.latency) this.fail('E_LATENCY_PARAM', path, `${name} cannot be modulated`);
      else if (this.accepts('mod', path, name, spec)) this.checkModulation(value, path, name, spec, count);
    } else {
      this.fail('E_SCHEMA', path, 'Expected const, param, beats, mod or resource');
    }
  }

  // Whether the sources exist is checked with the connections.
  private checkModulation(value: Fields, path: string, name: string, spec: SettingSpec, count: number): void {
    const { mod, base } = value;
    if (Array.isArray(mod)) {
      if (!this.hasFields(value, path, ['mod', 'base'])) return;
      if (mod.length === 0) this.fail('E_SCHEMA', `${path}.mod`, 'Expected at least one source');
      this.forEachItem(mod, `${path}.mod`, (item, at) => {
        if (!this.hasFields(item, at, ['source', 'amount'])) return;
        this.readIdentifier(item['source'], `${at}.source`);
        this.checkAmount(item['amount'], `${at}.amount`);
      });
    } else {
      if (!this.hasFields(value, path, ['mod', 'amount', 'base'])) return;
      this.readIdentifier(mod, `${path}.mod`);
      this.checkAmount(value['amount'], `${path}.amount`);
    }
    if (isObject(base) && (Object.hasOwn(base, 'mod') || Object.hasOwn(base, 'resource')))
      return this.fail('E_SCHEMA', `${path}.base`, 'Expected const, param or beats');
    this.readSetting(base, `${path}.base`, name, spec, count);
  }

  private checkAmount(value: unknown, path: string): void {
    if (!isObject(value)) {
      const amount = this.readNumber(value, path) ?? 0;
      if (Math.abs(amount) > 1) this.fail('E_RANGE', path, 'The amount must be from -1 to 1');
      return;
    }
    if (!this.hasFields(value, path, ['param'])) return;
    const id = this.readIdentifier(value['param'], `${path}.param`);
    if (id === undefined) return;
    const parameter = this.parameters.get(id);
    if (!parameter) this.fail('E_PARAM_REF', `${path}.param`, `No such parameter: ${id}`);
    else if (parameter['type'] !== 'float' || parameter['unit'] != null)
      this.fail('E_UNIT', `${path}.param`, 'An amount needs a float parameter without a unit');
  }

  private accepts(form: SettingForm | 'mod', path: string, name: string, spec: SettingSpec): boolean {
    if (spec.accepts.includes(form)) return true;
    this.fail('E_UNKNOWN_SETTING', path, `${name} does not accept this kind of value`);
    return false;
  }

  private checkResourceUse(value: unknown, path: string): void {
    const id = this.readIdentifier(value, path);
    if (id === undefined) return;
    if (!this.resources.has(id)) return this.fail('E_PARAM_REF', path, `No such resource: ${id}`);
    // Impulse responses are the only resources the current blocks take.
    if (this.resources.get(id) !== 'impulse') this.fail('E_UNIT', path, 'Expected an impulse resource');
  }

  private checkBeats(value: unknown, path: string): void {
    const text = this.readString(value, path) ?? '';
    if (!/^1\/(1|2|4|8|16|32|64)[.t]?$/.test(text))
      this.fail('E_SCHEMA', path, 'Expected a note length such as 1/8, 1/8. or 1/8t');
  }

  private checkConst(value: unknown, path: string, name: string, spec: SettingSpec, count: number): void {
    const { min = -Infinity, max = Infinity, options = [] } = spec;
    switch (spec.kind) {
      case 'float':
      case 'int': {
        const number = spec.kind === 'int' ? this.readInt(value, path) : this.readNumber(value, path);
        if (number !== undefined && (number < min || number > (spec.choiceIndex ? count - 1 : max)))
          this.fail('E_RANGE', path, `${name} is outside its range`);
        return;
      }
      case 'bool':
        this.readBool(value, path);
        return;
      case 'choice': {
        // Number-like options such as an FFT size may be written as numbers.
        const text = Number.isInteger(value) ? String(value) : this.readString(value, path);
        if (text !== undefined && !options.includes(text))
          this.fail('E_RANGE', path, `Not an option of ${name}: ${text}`);
        return;
      }
      case 'string':
        this.readIdentifier(value, path);
        return;
      case 'table': {
        const before = this.problems.length;
        this.forEachItem(value, path, (item, at) => {
          const number = this.readNumber(item, at);
          if (number !== undefined && (number < min || number > max))
            this.fail('E_RANGE', at, 'Table entry is outside its range');
        });
        const length = Array.isArray(value) ? value.length : 0;
        const [shortest, longest] = [spec.minLength ?? 0, spec.maxLength ?? Infinity];
        if (this.problems.length === before && (length < shortest || length > longest))
          this.fail('E_RANGE', path, `Expected ${shortest} to ${longest} entries`);
        return;
      }
      case 'resource':
        return; // Never accepts a constant.
    }
  }

  private checkParameterUse(value: unknown, path: string, name: string, spec: SettingSpec, count: number): void {
    const id = this.readIdentifier(value, path);
    if (id === undefined) return;
    const parameter = this.parameters.get(id);
    if (!parameter) return this.fail('E_PARAM_REF', path, `No such parameter: ${id}`);
    const type = parameter['type'];
    const isNumber = type === 'float' || type === 'int';
    const options = Array.isArray(parameter['options']) ? parameter['options'] : [];

    if (spec.latency && (parameter['automatable'] !== false || isNumber))
      return this.fail(
        'E_LATENCY_PARAM',
        path,
        `${name} changes the latency, so it needs a bool or choice parameter with automatable false`,
      );

    if (spec.kind === 'bool') {
      if (type !== 'bool') this.fail('E_UNIT', path, `${name} needs a bool parameter`);
    } else if (spec.kind === 'choice') {
      if (type !== 'choice') return this.fail('E_UNIT', path, `${name} needs a choice parameter`);
      const unknown = options.find((option) => !spec.options?.includes(option));
      if (unknown !== undefined) this.fail('E_UNIT', path, `Not an option of ${name}: ${unknown}`);
    } else if (spec.choiceIndex && type === 'choice') {
      if (options.length > count) this.fail('E_RANGE', path, `${id} has more options than there are inputs`);
    } else if (!isNumber) {
      this.fail('E_UNIT', path, `${name} needs a number parameter`);
    } else {
      const [unit, expected] = [parameter['unit'] ?? null, spec.unit ?? null];
      if (unit !== expected && !(isTime(unit) && isTime(expected)))
        this.fail('E_UNIT', path, `The unit of ${id} does not match ${name}`);
    }
  }

  // ---- Streams and migrations

  private checkStreams(value: unknown, path: string): void {
    const ids = new Set<string>();
    this.forEachItem(value, path, (item, at) => {
      if (!this.hasFields(item, at, ['id', 'node', 'kind'], ['size'])) return;
      const id = this.readIdentifier(item['id'], `${at}.id`) ?? '';
      // Frames carry the song position under this name, next to the streams.
      if (id === 'transport') this.fail('E_SCHEMA', `${at}.id`, 'Reserved stream id');
      this.readIdentifier(item['node'], `${at}.node`);
      const kinds = ['spectrum', 'meter', 'waveform', 'correlation', 'modValue'];
      const isSpectrum = (this.readOption(item['kind'], `${at}.kind`, kinds) ?? 'spectrum') === 'spectrum';
      if (Object.hasOwn(item, 'size') !== isSpectrum)
        return this.fail('E_SCHEMA', `${at}.size`, 'A spectrum stream, and no other, has a size');
      if (isSpectrum) this.readInt(item['size'], `${at}.size`);
      if (ids.has(id)) this.fail('E_DUPLICATE_ID', `${at}.id`, `Duplicate stream id: ${id}`);
      ids.add(id);
    });
  }

  private checkMigrations(value: unknown, path: string, pluginVersion: unknown): void {
    this.forEachItem(value, path, (item, at) => {
      if (!this.hasFields(item, at, ['before'], ['rename', 'map', 'remove', 'set'])) return;
      if (Object.keys(item).length !== 2)
        return this.fail('E_SCHEMA', at, 'Expected exactly one of rename, map, remove or set');
      const before = this.readString(item['before'], `${at}.before`) ?? '';
      if (!isSemver(before)) this.fail('E_SCHEMA', `${at}.before`, 'Expected a semver version');
      else if (typeof pluginVersion === 'string' && isSemver(pluginVersion) && isLaterVersion(before, pluginVersion))
        this.fail('E_MIGRATION', `${at}.before`, 'Later than the plugin version');

      if (Object.hasOwn(item, 'remove')) {
        this.forEachItem(item['remove'], `${at}.remove`, (id, idPath) => void this.readIdentifier(id, idPath));
        return;
      }
      const rule = (['rename', 'map', 'set'] as const).find((name) => Object.hasOwn(item, name))!;
      this.forEachMember(item[rule], `${at}.${rule}`, (id, change, idPath) => {
        if (!isIdentifier(id)) this.fail('E_SCHEMA', idPath, `Not a valid id: ${id}`);
        if (rule === 'rename') this.readIdentifier(change, idPath);
        else if (rule === 'map') this.checkRanges(change, idPath);
        else if (typeof change !== 'boolean' && typeof change !== 'string') this.readNumber(change, idPath);
      });
    });
  }

  private checkRanges(value: unknown, path: string): void {
    if (!this.hasFields(value, path, ['from', 'to'])) return;
    const from = this.readPair(value['from'], `${path}.from`);
    const to = this.readPair(value['to'], `${path}.to`);
    if (from && to && from[0] === from[1]) this.fail('E_SCHEMA', `${path}.from`, 'The range must not be empty');
  }
}

/** The Audio Unit type of a plugin. */
export function makeAuType(pluginKind: unknown, takesMidi: boolean): string {
  if (pluginKind === 'instrument') return 'aumu';
  if (pluginKind === 'midi') return 'aumi';
  return takesMidi ? 'aumf' : 'aufx';
}
