/**
 * Monster codes (user, 2026-12-12; built on the Developer → Monster builder page): rebuild a monster they met (its name, combat power, HP, starting Block
 * and every item in its 6×5 bag, custom items included) and send it as one line of text. The full format is
 * written up in docs/monster-code.md; keep the two in step.
 *
 * In short: "M" + base-85 text (the build codes' 85 Discord-safe characters) of a byte string:
 *   [format version: 1 byte] [records…] [CRC-32 of everything before it: 4 bytes]
 * Every record is <tag varint> <length varint> <payload>, so a reader skips tags it doesn't know (new fields never
 * break old readers, and old codes always read in new ones). Numbers are LEB128 varints, so ids and counts have no
 * ceiling (10,000+ items fit in 2 bytes). Strings (item ids, tags, effect names) are a reference into the build
 * codes' append-only CODE_TABLE, or written out in full, so any new item or effect id works before it's in a table.
 */
import { CODE_TABLE } from './codeTable';
import { CODE_ALPHABET } from './buildCode';

export const MONSTER_CODE_PREFIX = 'M';
/** The format version this simulator writes. Readers accept any version (unknown records are skipped). */
export const MONSTER_FORMAT_VERSION = 1;
/** Every enemy bag is 6 wide, 5 tall (user, 2026-12-12). */
export const MONSTER_BAG: { readonly width: number; readonly height: number } = { width: 6, height: 5 };
/** Fixed order in codes: append only. */
export const MONSTER_GRADES = ['normal', 'elite', 'boss'] as const;
export const MONSTER_RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'] as const;

export type MonsterGrade = (typeof MONSTER_GRADES)[number];

export interface MonsterCell {
  x: number;
  y: number;
}

/** An item the player made: what the game shows on it. Numbers are as shown in game (damage is the flat number). */
export interface CustomMonsterItem {
  name: string;
  rarity?: string;
  /** Item cells and item dots, relative to the item's top-left cell (unturned). */
  shape: MonsterCell[];
  dots: MonsterCell[];
  /** The weapon damage number shown on the item. */
  damage?: number;
  cooldown?: number;
  accuracy?: number;
  crit_chance?: number;
  hits?: number;
  tags: string[];
  /** The item's description, as the game writes it. */
  effect_text?: string;
  /** Structured abilities in the simulator's item-effect format (optional). */
  effects?: unknown[];
  /** The game item it was copied from, if any. */
  based_on?: string;
  /** Any other stat, by id (room for new stats without a new format). */
  extra?: Record<string, unknown>;
}

export type MonsterItemRef = { kind: 'game'; id: string } | { kind: 'custom'; index: number };

export interface MonsterPlacement {
  item: MonsterItemRef;
  /** Top-left of the turned item, in bag cells. */
  x: number;
  y: number;
  /** 0, 90, 180, 270 (clockwise). */
  rotation: number;
  /** The bag cells it covers, as y * width + x (0 … 29 in the 6×5 bag): written in the code so a later shape change can't move it. */
  cells: number[];
}

export interface MonsterSubmission {
  name: string;
  grade?: MonsterGrade;
  combat_power?: number;
  hp?: number;
  block?: number;
  notes?: string;
  bag: { width: number; height: number };
  custom_items: CustomMonsterItem[];
  placements: MonsterPlacement[];
}

export interface DecodedMonster {
  monster: MonsterSubmission;
  version: number;
  /** Things the reader didn't understand (a newer simulator made the code): shown, never fatal. */
  warnings: string[];
}

export const emptyMonster = (): MonsterSubmission => ({ name: '', bag: { ...MONSTER_BAG }, custom_items: [], placements: [] });

// ---------------------------------------------------------------- tags (append only; never reuse a number)

const T = { name: 1, grade: 2, combat_power: 3, hp: 4, block: 5, bag: 6, notes: 7, custom_item: 8, placement: 9 } as const;
const I = { name: 1, rarity: 2, shape: 3, dots: 4, damage: 5, cooldown: 6, accuracy: 7, crit_chance: 8, hits: 9, tag: 10, effect_text: 11, effects: 12, based_on: 13, extra: 14 } as const;
const NUM_FIELDS: Record<number, 'damage' | 'cooldown' | 'accuracy' | 'crit_chance'> = { [I.damage]: 'damage', [I.cooldown]: 'cooldown', [I.accuracy]: 'accuracy', [I.crit_chance]: 'crit_chance' };
const P = { game_item: 1, custom_item: 2, x: 3, y: 4, rotation: 5, cells: 6 } as const;
/** Generic value types (for effects and extra stats). */
const V = { null: 0, false: 1, true: 2, number: 3, string: 4, array: 5, object: 6 } as const;

// ---------------------------------------------------------------- bytes

class Out {
  bytes: number[] = [];
  byte(b: number) {
    this.bytes.push(b & 0xff);
  }
  /** Unsigned LEB128. */
  varint(n: number | bigint) {
    let v = BigInt(n);
    if (v < 0n) throw new Error(`can't write ${n} as a whole number`);
    do {
      const low = Number(v & 0x7fn);
      v >>= 7n;
      this.byte(v > 0n ? low | 0x80 : low);
    } while (v > 0n);
  }
  /** Signed: zigzag then varint. */
  zigzag(n: number | bigint) {
    const v = BigInt(n);
    this.varint(v >= 0n ? v * 2n : -v * 2n - 1n);
  }
  /** Any finite number: decimal places, then the zigzag whole number (1.5 = 1, 15). */
  num(v: number) {
    if (!Number.isFinite(v)) throw new Error(`can't write ${v} in a monster code`);
    for (let d = 0; d <= 9; d++) {
      const m = Math.round(v * 10 ** d);
      if (Math.abs(m - v * 10 ** d) < 1e-9 * Math.max(1, Math.abs(m))) {
        this.varint(d);
        this.zigzag(BigInt(m));
        return;
      }
    }
    // More than 9 decimals: keep 9.
    this.varint(9);
    this.zigzag(BigInt(Math.round(v * 1e9)));
  }
  raw(bytes: readonly number[]) {
    for (const b of bytes) this.byte(b);
  }
  utf8(s: string) {
    this.raw([...new TextEncoder().encode(s)]);
  }
  /** A string reference: even = CODE_TABLE index × 2; odd = (byte length × 2 + 1) then the UTF-8 bytes. */
  strref(s: string) {
    const i = TABLE_INDEX.get(s);
    if (i !== undefined) return this.varint(BigInt(i) * 2n);
    const b = new TextEncoder().encode(s);
    this.varint(BigInt(b.length) * 2n + 1n);
    this.raw([...b]);
  }
  value(v: unknown) {
    if (v === null || v === undefined) this.varint(V.null);
    else if (v === false) this.varint(V.false);
    else if (v === true) this.varint(V.true);
    else if (typeof v === 'number') {
      this.varint(V.number);
      this.num(v);
    } else if (typeof v === 'string') {
      this.varint(V.string);
      this.strref(v);
    } else if (Array.isArray(v)) {
      this.varint(V.array);
      this.varint(v.length);
      for (const x of v) this.value(x);
    } else if (typeof v === 'object') {
      const entries = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined);
      this.varint(V.object);
      this.varint(entries.length);
      for (const [k, x] of entries) {
        this.strref(k);
        this.value(x);
      }
    } else throw new Error(`can't put ${typeof v} in a monster code`);
  }
  /** A tagged record: tag, length, payload. */
  record(tag: number, fill: (o: Out) => void) {
    const inner = new Out();
    fill(inner);
    this.varint(tag);
    this.varint(inner.bytes.length);
    this.raw(inner.bytes);
  }
}

class In {
  at = 0;
  constructor(
    private readonly bytes: Uint8Array,
    private readonly end = bytes.length,
  ) {}
  done() {
    return this.at >= this.end;
  }
  bytesLeft() {
    return this.end - this.at;
  }
  byte(): number {
    if (this.at >= this.end) throw new Error('the code is cut off');
    return this.bytes[this.at++]!;
  }
  bigvar(): bigint {
    let v = 0n;
    let shift = 0n;
    for (;;) {
      const b = this.byte();
      v |= BigInt(b & 0x7f) << shift;
      if (!(b & 0x80)) return v;
      shift += 7n;
      if (shift > 700n) throw new Error('the code is damaged');
    }
  }
  varint(): number {
    const v = this.bigvar();
    if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('the code is damaged (a number is too big)');
    return Number(v);
  }
  zigzagBig(): bigint {
    const z = this.bigvar();
    return z % 2n === 0n ? z / 2n : -(z + 1n) / 2n;
  }
  zigzag(): number {
    return Number(this.zigzagBig());
  }
  num(): number {
    const d = this.varint();
    if (d > 30) throw new Error('the code is damaged');
    return Number(this.zigzagBig()) / 10 ** d;
  }
  take(n: number): Uint8Array {
    if (this.at + n > this.end) throw new Error('the code is cut off');
    const b = this.bytes.subarray(this.at, this.at + n);
    this.at += n;
    return b;
  }
  utf8(n: number) {
    return new TextDecoder().decode(this.take(n));
  }
  strref(): string {
    const v = this.bigvar();
    if (v % 2n === 0n) {
      const s = CODE_TABLE[Number(v / 2n)];
      if (s === undefined) throw new Error('the code names something this simulator doesn\'t know yet (made by a newer version)');
      return s;
    }
    return this.utf8(Number(v / 2n));
  }
  value(depth = 0): unknown {
    if (depth > 64) throw new Error('the code is damaged');
    const t = this.varint();
    switch (t) {
      case V.null:
        return null;
      case V.false:
        return false;
      case V.true:
        return true;
      case V.number:
        return this.num();
      case V.string:
        return this.strref();
      case V.array:
        return Array.from({ length: this.varint() }, () => this.value(depth + 1));
      case V.object: {
        const o: Record<string, unknown> = {};
        const n = this.varint();
        for (let i = 0; i < n; i++) {
          const k = this.strref();
          o[k] = this.value(depth + 1);
        }
        return o;
      }
      default:
        throw new Error('the code is damaged (unknown value type)');
    }
  }
  /** Read records to the end: calls `on` for each with a reader limited to its payload. */
  records(on: (tag: number, r: In) => void) {
    while (!this.done()) {
      const tag = this.varint();
      const len = this.varint();
      if (this.at + len > this.end) throw new Error('the code is cut off');
      const sub = new In(this.bytes, this.at + len);
      sub.at = this.at;
      on(tag, sub);
      this.at += len;
    }
  }
}

const TABLE_INDEX = new Map(CODE_TABLE.map((s, i) => [s, i]));

// ---------------------------------------------------------------- CRC-32 (IEEE, as in zip / PNG)

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(bytes: ArrayLike<number>): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------------------------------------------------------------- base 85 text (4 bytes → 5 characters)

export function bytesToText(bytes: ArrayLike<number>): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 4) {
    const n = Math.min(4, bytes.length - i);
    let v = 0;
    for (let j = 0; j < 4; j++) v = v * 256 + (j < n ? bytes[i + j]! : 0);
    const digits: string[] = [];
    for (let j = 0; j < 5; j++) {
      digits.push(CODE_ALPHABET[v % 85]!);
      v = Math.floor(v / 85);
    }
    out += digits.reverse().slice(0, n + 1).join('');
  }
  return out;
}

export function textToBytes(text: string): Uint8Array {
  if (text.length % 5 === 1) throw new Error('the code is cut off');
  const out: number[] = [];
  for (let i = 0; i < text.length; i += 5) {
    const chunk = text.slice(i, i + 5);
    let v = 0;
    for (let j = 0; j < 5; j++) {
      const d = j < chunk.length ? CODE_ALPHABET.indexOf(chunk[j]!) : 84;
      if (d < 0) throw new Error(`"${chunk[j]}" isn't a code character`);
      v = v * 85 + d;
    }
    if (v > 0xffffffff) throw new Error('the code is damaged');
    const four = [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
    out.push(...four.slice(0, chunk.length - 1));
  }
  return Uint8Array.from(out);
}

// ---------------------------------------------------------------- encode

const cellIndex = (c: MonsterCell, width: number) => c.y * width + c.x;

function writeCells(o: Out, cells: readonly MonsterCell[]) {
  o.varint(cells.length);
  for (const c of cells) {
    o.zigzag(c.x);
    o.zigzag(c.y);
  }
}

export function encodeMonsterCode(m: MonsterSubmission): string {
  const o = new Out();
  o.byte(MONSTER_FORMAT_VERSION);
  if (m.name) o.record(T.name, (r) => r.utf8(m.name));
  if (m.grade) o.record(T.grade, (r) => r.varint(MONSTER_GRADES.indexOf(m.grade!)));
  if (m.combat_power !== undefined) o.record(T.combat_power, (r) => r.num(m.combat_power!));
  if (m.hp !== undefined) o.record(T.hp, (r) => r.num(m.hp!));
  if (m.block !== undefined) o.record(T.block, (r) => r.num(m.block!));
  const bag = m.bag ?? MONSTER_BAG;
  if (bag.width !== MONSTER_BAG.width || bag.height !== MONSTER_BAG.height)
    o.record(T.bag, (r) => {
      r.varint(bag.width);
      r.varint(bag.height);
    });
  if (m.notes) o.record(T.notes, (r) => r.utf8(m.notes!));
  for (const it of m.custom_items) {
    o.record(T.custom_item, (r) => {
      r.record(I.name, (x) => x.utf8(it.name));
      if (it.rarity) {
        const ri = MONSTER_RARITIES.indexOf(it.rarity as (typeof MONSTER_RARITIES)[number]);
        if (ri < 0) throw new Error(`unknown rarity "${it.rarity}"`);
        r.record(I.rarity, (x) => x.varint(ri));
      }
      r.record(I.shape, (x) => writeCells(x, it.shape));
      if (it.dots.length) r.record(I.dots, (x) => writeCells(x, it.dots));
      for (const k of ['damage', 'cooldown', 'accuracy', 'crit_chance'] as const) if (it[k] !== undefined) r.record(I[k], (x) => x.num(it[k]!));
      if (it.hits !== undefined) r.record(I.hits, (x) => x.varint(it.hits!));
      for (const t of it.tags) r.record(I.tag, (x) => x.strref(t));
      if (it.effect_text) r.record(I.effect_text, (x) => x.utf8(it.effect_text!));
      if (it.effects?.length) r.record(I.effects, (x) => x.value(it.effects));
      if (it.based_on) r.record(I.based_on, (x) => x.strref(it.based_on!));
      for (const [k, v] of Object.entries(it.extra ?? {}))
        r.record(I.extra, (x) => {
          x.strref(k);
          x.value(v);
        });
    });
  }
  for (const p of m.placements) {
    o.record(T.placement, (r) => {
      if (p.item.kind === 'game') r.record(P.game_item, (x) => x.strref((p.item as { id: string }).id));
      else r.record(P.custom_item, (x) => x.varint((p.item as { index: number }).index));
      r.record(P.x, (x) => x.zigzag(p.x));
      r.record(P.y, (x) => x.zigzag(p.y));
      if (p.rotation) r.record(P.rotation, (x) => x.varint(Math.round(p.rotation / 90) % 4));
      // Cells as one bit mask: bit (y * width + x).
      r.record(P.cells, (x) => x.varint(p.cells.reduce((acc, c) => acc | (1n << BigInt(c)), 0n)));
    });
  }
  o.raw(u32(crc32(o.bytes)));
  return MONSTER_CODE_PREFIX + bytesToText(o.bytes);
}

const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];

// ---------------------------------------------------------------- decode

function readCells(r: In): MonsterCell[] {
  return Array.from({ length: r.varint() }, () => ({ x: r.zigzag(), y: r.zigzag() }));
}

/**
 * The end of a monster test link (the Discord bot posts these): `#monster=` and the code as base64url, so only letters,
 * digits, - and _. Codes have characters like # % < { that some phones and apps change or cut inside a link.
 */
export const monsterHash = (code: string): string => `#monster=${btoa(code).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;

/**
 * The code in a monster test link, or null when the address isn't one. Links made before 2026-12-24 have the code itself,
 * URL-escaped: those start with M, and base64url of a code always starts with T.
 */
export function monsterCodeFromHash(hash: string): string | null {
  const text = /^#monster=(.+)$/.exec(hash)?.[1];
  if (!text) return null;
  try {
    return text.startsWith(MONSTER_CODE_PREFIX) ? decodeURIComponent(text) : atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  } catch {
    return null;
  }
}

/** Looks like a monster code (one word of code characters starting with M). */
export const looksLikeMonsterCode = (text: string) => /^M[0-9A-Za-z!"#$%&'()+,\-./;<=?[\]^{}]{6,}$/.test(text.replace(/\s+/g, ''));

export function decodeMonsterCode(code: string): DecodedMonster {
  const text = code.replace(/\s+/g, '');
  if (!text) throw new Error('there is no code');
  if (text[0] !== MONSTER_CODE_PREFIX) throw new Error(/^[A-L]$/.test(text[0]!) ? "that's a build code, not a monster code" : "that isn't a monster code");
  const bytes = textToBytes(text.slice(1));
  if (bytes.length < 5) throw new Error('the code is cut off');
  const body = bytes.subarray(0, bytes.length - 4);
  const sum = bytes.subarray(bytes.length - 4);
  if (crc32(body) !== ((sum[0]! << 24) | (sum[1]! << 16) | (sum[2]! << 8) | sum[3]!) >>> 0) throw new Error('the code is damaged or cut off (a character is missing or wrong)');
  const version = body[0]!;
  const warnings: string[] = [];
  if (version > MONSTER_FORMAT_VERSION) warnings.push(`Made by a newer simulator (format ${version}): some parts may be missing here.`);
  const m = emptyMonster();
  const unknown = (where: string, tag: number) => warnings.push(`Skipped an unknown ${where} field (#${tag}).`);
  const top = new In(body);
  top.at = 1;
  top.records((tag, r) => {
    switch (tag) {
      case T.name:
        m.name = r.utf8(r.bytesLeft());
        break;
      case T.grade: {
        const g = MONSTER_GRADES[r.varint()];
        if (g) m.grade = g;
        else warnings.push('Unknown monster grade.');
        break;
      }
      case T.combat_power:
        m.combat_power = r.num();
        break;
      case T.hp:
        m.hp = r.num();
        break;
      case T.block:
        m.block = r.num();
        break;
      case T.bag:
        m.bag = { width: r.varint(), height: r.varint() };
        break;
      case T.notes:
        m.notes = r.utf8(r.bytesLeft());
        break;
      case T.custom_item: {
        const it: CustomMonsterItem = { name: '', shape: [], dots: [], tags: [] };
        r.records((t, x) => {
          switch (t) {
            case I.name:
              it.name = x.utf8(x.bytesLeft());
              break;
            case I.rarity:
              it.rarity = MONSTER_RARITIES[x.varint()] ?? undefined;
              break;
            case I.shape:
              it.shape = readCells(x);
              break;
            case I.dots:
              it.dots = readCells(x);
              break;
            case I.damage:
            case I.cooldown:
            case I.accuracy:
            case I.crit_chance:
              it[NUM_FIELDS[t]!] = x.num();
              break;
            case I.hits:
              it.hits = x.varint();
              break;
            case I.tag:
              it.tags.push(x.strref());
              break;
            case I.effect_text:
              it.effect_text = x.utf8(x.bytesLeft());
              break;
            case I.effects:
              it.effects = x.value() as unknown[];
              break;
            case I.based_on:
              it.based_on = x.strref();
              break;
            case I.extra: {
              const k = x.strref();
              (it.extra ??= {})[k] = x.value();
              break;
            }
            default:
              unknown('item', t);
          }
        });
        m.custom_items.push(it);
        break;
      }
      case T.placement: {
        let item: MonsterItemRef | null = null;
        const p = { x: 0, y: 0, rotation: 0, cells: [] as number[] };
        r.records((t, x) => {
          switch (t) {
            case P.game_item:
              item = { kind: 'game', id: x.strref() };
              break;
            case P.custom_item:
              item = { kind: 'custom', index: x.varint() };
              break;
            case P.x:
              p.x = x.zigzag();
              break;
            case P.y:
              p.y = x.zigzag();
              break;
            case P.rotation:
              p.rotation = (x.varint() % 4) * 90;
              break;
            case P.cells: {
              let mask = x.bigvar();
              for (let i = 0; mask > 0n; i++, mask >>= 1n) if (mask & 1n) p.cells.push(i);
              break;
            }
            default:
              unknown('placement', t);
          }
        });
        if (item) m.placements.push({ item, ...p });
        else warnings.push('Skipped a placed item with no item.');
        break;
      }
      default:
        unknown('monster', tag);
    }
  });
  for (const p of m.placements) if (p.item.kind === 'custom' && !m.custom_items[p.item.index]) throw new Error('the code is damaged (a placed item points at a custom item that isn\'t there)');
  return { monster: m, version, warnings };
}

// ---------------------------------------------------------------- helpers for the page

/** Turn cells clockwise like the bag engine, then move them so the top-left is (0, 0). */
export function turnCells(cells: readonly MonsterCell[], dots: readonly MonsterCell[], rotation: number): { cells: MonsterCell[]; dots: MonsterCell[] } {
  const r = ((Math.round(rotation / 90) % 4) + 4) % 4;
  const turn = (c: MonsterCell): MonsterCell => {
    let { x, y } = c;
    for (let i = 0; i < r; i++) [x, y] = [-y, x];
    return { x, y };
  };
  const tc = cells.map(turn);
  const td = dots.map(turn);
  const minX = Math.min(...tc.map((c) => c.x));
  const minY = Math.min(...tc.map((c) => c.y));
  const move = (c: MonsterCell) => ({ x: c.x - minX + 0, y: c.y - minY + 0 });
  return { cells: tc.map(move), dots: td.map(move) };
}

/** The bag cells (y * width + x) an item covers at x, y, turned; null when a cell is off the bag. */
export function coveredCells(shape: readonly MonsterCell[], at: { x: number; y: number; rotation: number }, bag = MONSTER_BAG): number[] | null {
  const { cells } = turnCells(shape, [], at.rotation);
  const out: number[] = [];
  for (const c of cells) {
    const x = c.x + at.x;
    const y = c.y + at.y;
    if (x < 0 || y < 0 || x >= bag.width || y >= bag.height) return null;
    out.push(cellIndex({ x, y }, bag.width));
  }
  return out.sort((a, b) => a - b);
}

/** "A1" style name of a bag cell: column letter (A–F), row number (1–5). */
export const cellName = (i: number, width: number = MONSTER_BAG.width) => `${String.fromCharCode(65 + (i % width))}${Math.floor(i / width) + 1}`;
