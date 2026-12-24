/**
 * Build codes (user, 2026-11-24): a build (and optionally the whole account) as one short line of text to copy and
 * paste, in place of build files. Only 85 characters are used: letters, digits and the symbols that Discord leaves
 * alone (no * _ ~ ` | > \ : @ and no spaces), so a code survives being pasted in a chat.
 *
 * A code is the format letter ("A") and then a bit stream written in base 85, with a 12-bit check value at the end
 * so a mistyped or cut-off code is caught. Item, hero, pet … ids and the save files' field names are written as
 * their number in CODE_TABLE (append-only, see codeTable.ts); anything not in it is written out in full, so a code
 * never depends on the table being complete.
 *
 * What's in it (bit flags at the start): the build (name, hero, bag, items, storage, enhanced cells), gear, pets, skins,
 * the battle settings, the account. Decoding gives the raw build-file (and account-file) objects of the save format
 * the code was made with; readBuild / readAccount then migrate them like any saved file, so a code made today still
 * opens after the save format changes. Never change how format "A" is read: add a new letter.
 */
import { CODE_TABLE } from './codeTable';

export const CODE_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!"#$%&\'()+,-./;<=?[]^{}';
const BASE = BigInt(CODE_ALPHABET.length);
const FORMAT = 'A';
/** Rarity order in codes (fixed: never follow the config). */
const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'] as const;
const CHECK_BITS = 12;

type Raw = Record<string, unknown>;

export interface CodeParts {
  /** Name, hero, bag, items, storage, enhanced cells (and older files' manual stat adjustments). */
  build: boolean;
  gear: boolean;
  pets: boolean;
  skins: boolean;
  /** Battle settings: mode, opponent, seed, runs, chapter. */
  battle: boolean;
}
/** What Export puts in by default (user, 2026-11-24): build, gear, pets and skins. */
export const DEFAULT_PARTS: CodeParts = { build: true, gear: true, pets: true, skins: true, battle: false };

export interface DecodedCode {
  /** The save-format version the code was made with. */
  version: number;
  parts: CodeParts;
  /** A raw build file (only the parts in the code). */
  build: Raw;
  /** A raw account file, when the code has the account in it. */
  account: Raw | null;
}

// ---------------------------------------------------------------- bits

class Writer {
  bits: number[] = [];
  put(n: number, width: number) {
    for (let i = width - 1; i >= 0; i--) this.bits.push(Math.floor(n / 2 ** i) % 2);
  }
  flag(b: boolean | undefined) {
    this.bits.push(b ? 1 : 0);
  }
  /** Unsigned: 4-bit groups, each after a "more follows" bit. */
  uint(n: number) {
    if (!Number.isInteger(n) || n < 0) throw new Error(`can't write ${n} as a whole number`);
    const groups: number[] = [];
    do {
      groups.push(n % 16);
      n = Math.floor(n / 16);
    } while (n > 0);
    groups.forEach((g, i) => {
      this.flag(i < groups.length - 1);
      this.put(g, 4);
    });
  }
  int(n: number) {
    this.uint(n >= 0 ? n * 2 : -n * 2 - 1);
  }
  /** Small offsets (bag cells): 5 bits for -8 … 22, else an escape and the full number. */
  cell(n: number) {
    if (Number.isInteger(n) && n >= -8 && n <= 22) this.put(n + 8, 5);
    else {
      this.put(31, 5);
      this.int(Math.round(n));
    }
  }
  num(v: number) {
    if (Number.isInteger(v) && Math.abs(v) < 2 ** 48) {
      this.put(0, 2);
      this.int(v);
      return;
    }
    for (let d = 1; d <= 7; d++) {
      const m = Math.round(v * 10 ** d);
      if (Math.abs(m) < 2 ** 48 && m / 10 ** d === v) {
        this.put(1, 2);
        this.put(d, 3);
        this.int(m);
        return;
      }
    }
    this.put(2, 2);
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, v);
    for (let i = 0; i < 8; i++) this.put(view.getUint8(i), 8);
  }
  str(s: string, width: number) {
    const i = INDEX.get(s);
    if (i !== undefined) {
      this.flag(true);
      this.put(i, width);
      return;
    }
    this.flag(false);
    const bytes = new TextEncoder().encode(s);
    this.uint(bytes.length);
    for (const b of bytes) this.put(b, 8);
  }
  /** Any JSON-like value: null, booleans, numbers, strings, arrays, objects. */
  value(v: unknown, width: number) {
    if (v === null || v === undefined) this.put(0, 3);
    else if (v === false) this.put(1, 3);
    else if (v === true) this.put(2, 3);
    else if (typeof v === 'number') {
      this.put(3, 3);
      this.num(v);
    } else if (typeof v === 'string') {
      this.put(4, 3);
      this.str(v, width);
    } else if (Array.isArray(v)) {
      this.put(5, 3);
      this.uint(v.length);
      for (const x of v) this.value(x, width);
    } else if (typeof v === 'object') {
      const entries = Object.entries(v as Raw).filter(([, x]) => x !== undefined);
      this.put(6, 3);
      this.uint(entries.length);
      for (const [k, x] of entries) {
        this.str(k, width);
        this.value(x, width);
      }
    } else throw new Error(`can't put ${typeof v} in a code`);
  }
}

class Reader {
  at = 0;
  constructor(private readonly bits: number[]) {}
  get(width: number): number {
    if (this.at + width > this.bits.length) throw new Error('the code is cut off');
    let n = 0;
    for (let i = 0; i < width; i++) n = n * 2 + this.bits[this.at++]!;
    return n;
  }
  flag() {
    return this.get(1) === 1;
  }
  uint(): number {
    let n = 0;
    let scale = 1;
    for (;;) {
      const more = this.flag();
      n += this.get(4) * scale;
      scale *= 16;
      if (!more) return n;
    }
  }
  int() {
    const z = this.uint();
    return z % 2 === 0 ? z / 2 : -(z + 1) / 2;
  }
  cell() {
    const c = this.get(5);
    return c === 31 ? this.int() : c - 8;
  }
  num(): number {
    const tag = this.get(2);
    if (tag === 0) return this.int();
    if (tag === 1) {
      const d = this.get(3);
      return this.int() / 10 ** d;
    }
    const view = new DataView(new ArrayBuffer(8));
    for (let i = 0; i < 8; i++) view.setUint8(i, this.get(8));
    return view.getFloat64(0);
  }
  str(width: number): string {
    if (this.flag()) {
      const i = this.get(width);
      const s = CODE_TABLE[i];
      if (s === undefined) throw new Error('the code was made by a newer version of the simulator');
      return s;
    }
    const n = this.uint();
    const bytes = new Uint8Array(n);
    for (let i = 0; i < n; i++) bytes[i] = this.get(8);
    return new TextDecoder().decode(bytes);
  }
  value(width: number): unknown {
    const tag = this.get(3);
    switch (tag) {
      case 0:
        return null;
      case 1:
        return false;
      case 2:
        return true;
      case 3:
        return this.num();
      case 4:
        return this.str(width);
      case 5: {
        const n = this.uint();
        return Array.from({ length: n }, () => this.value(width));
      }
      case 6: {
        const n = this.uint();
        const o: Raw = {};
        for (let i = 0; i < n; i++) {
          const k = this.str(width);
          o[k] = this.value(width);
        }
        return o;
      }
      default:
        throw new Error('the code is damaged');
    }
  }
}

const INDEX = new Map(CODE_TABLE.map((s, i) => [s, i]));
const widthFor = (n: number) => Math.max(1, Math.ceil(Math.log2(Math.max(2, n))));

/** FNV-1a over the bits, folded to CHECK_BITS. */
function check(bits: number[]): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = byte * 2 + (bits[i + j] ?? 0);
    h ^= byte;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= bits.length;
  h = Math.imul(h, 0x01000193) >>> 0;
  return ((h ^ (h >>> 12) ^ (h >>> 24)) >>> 0) % 2 ** CHECK_BITS;
}

function toText(bits: number[]): string {
  let v = 1n;
  for (const b of bits) v = v * 2n + BigInt(b);
  const out: string[] = [];
  while (v > 0n) {
    out.push(CODE_ALPHABET[Number(v % BASE)]!);
    v /= BASE;
  }
  return out.reverse().join('');
}

function fromText(text: string): number[] {
  let v = 0n;
  for (const ch of text) {
    const d = CODE_ALPHABET.indexOf(ch);
    if (d < 0) throw new Error(`"${ch}" isn't a build-code character`);
    v = v * BASE + BigInt(d);
  }
  const bin = v.toString(2);
  if (!bin.startsWith('1') || v === 0n) throw new Error('the code is damaged');
  return [...bin.slice(1)].map((c) => (c === '1' ? 1 : 0));
}

// ---------------------------------------------------------------- build parts

const asArr = (v: unknown): Raw[] => (Array.isArray(v) ? (v as Raw[]) : []);

function writeGearRef(w: Writer, r: Raw, width: number) {
  w.str(String(r.id), width);
  const ri = RARITIES.indexOf(r.rarity as (typeof RARITIES)[number]);
  if (ri < 0) throw new Error(`unknown gear rarity ${String(r.rarity)}`);
  w.put(ri, 3);
  w.uint(Number(r.tier ?? 0));
  w.uint(Number(r.level ?? 1));
  w.flag(r.bonus_value !== undefined);
  if (r.bonus_value !== undefined) w.num(Number(r.bonus_value));
}
function readGearRef(r: Reader, width: number): Raw {
  const id = r.str(width);
  const rarity = RARITIES[r.get(3)];
  if (!rarity) throw new Error('the code is damaged');
  const tier = r.uint();
  const level = r.uint();
  const out: Raw = { id, rarity, tier, level };
  if (r.flag()) out.bonus_value = r.num();
  return out;
}

/**
 * A build (a build file as writeBuild makes it, see files.ts) as a code, with only `parts`; `account` (an account
 * file) is added when given. Placement and storage ids aren't kept (they're made again when it's opened).
 */
export function encodeBuildCode(build: Raw, parts: CodeParts, account?: Raw | null): string {
  const width = widthFor(CODE_TABLE.length);
  const w = new Writer();
  w.put(width, 5);
  w.uint(Number(build.version ?? 1));
  for (const p of [parts.build, parts.gear, parts.pets, parts.skins, parts.battle, !!account]) w.flag(p);
  if (parts.build) {
    w.flag(typeof build.name === 'string' && build.name !== '');
    if (typeof build.name === 'string' && build.name !== '') w.str(build.name, width);
    w.flag(!!build.hero);
    if (build.hero) w.str(String(build.hero), width);
    // Version 9: a double-up build's second hero (codes made before don't have this flag).
    if (Number(build.version ?? 1) >= 9) {
      w.flag(!!build.partner_hero);
      if (build.partner_hero) w.str(String(build.partner_hero), width);
    }
    const mask = (build.bag as { mask?: number[] } | undefined)?.mask;
    w.flag(!!mask);
    if (mask) {
      w.uint(mask.length);
      for (const m of mask) w.flag(m === 1);
    }
    const placements = asArr(build.placements);
    w.uint(placements.length);
    for (const p of placements) {
      w.str(String(p.item), width);
      w.cell(Number(p.x));
      w.cell(Number(p.y));
      w.put(Math.round(Number(p.rotation ?? 0) / 90) % 4, 2);
      w.flag(!!p.supply);
    }
    const storage = asArr(build.storage);
    w.uint(storage.length);
    for (const s of storage) {
      w.str(String(s.item), width);
      // Where it sits in the box, to 1/256 of its size.
      w.int(Math.round(Number(s.x) * 256));
      w.int(Math.round(Number(s.y) * 256));
      w.put(Math.round(Number(s.rotation ?? 0) / 90) % 4, 2);
      w.flag(!!s.supply);
    }
    const enhanced = asArr(build.enhanced_cells);
    w.uint(enhanced.length);
    for (const c of enhanced) {
      w.cell(Number(c.x));
      w.cell(Number(c.y));
    }
    const ds = build.detailed_stats as Raw | undefined;
    w.flag(!!ds && Object.keys(ds).length > 0);
    if (ds && Object.keys(ds).length > 0) w.value(ds, width);
  }
  if (parts.gear) {
    const g = (build.gear ?? {}) as Raw;
    for (const slot of ['weapon', 'shield'] as const) {
      const r = g[slot] as Raw | null | undefined;
      w.flag(!!r);
      if (r) writeGearRef(w, r, width);
    }
    for (const slot of ['rings', 'gloves'] as const) {
      const list = asArr(g[slot]);
      w.uint(list.length);
      for (const r of list) writeGearRef(w, r, width);
    }
  }
  if (parts.pets) {
    const pets = asArr(build.pets);
    w.uint(pets.length);
    for (const p of pets) {
      w.str(String(p.id), width);
      w.flag(p.active !== false);
      // Version 12: lasting spawns from earlier rounds (codes made before don't have this flag).
      if (Number(build.version ?? 1) >= 12) {
        w.flag(Number(p.kept ?? 0) > 0);
        if (Number(p.kept ?? 0) > 0) w.uint(Number(p.kept));
      }
    }
  }
  if (parts.skins) {
    const skins = asArr(build.skins);
    w.uint(skins.length);
    for (const s of skins) {
      w.str(String(s.id), width);
      w.flag(!!s.quest_done);
      w.flag(!!s.quest_forced);
    }
  }
  if (parts.battle) w.value(build.battle ?? null, width);
  if (account) {
    const { version: _v, migrated_from_v1: _m, ...rest } = account;
    w.value(rest, width);
  }
  w.put(check(w.bits), CHECK_BITS);
  return FORMAT + toText(w.bits);
}

/** A code back as raw build (and account) files. Throws with a message for the player when it can't be read. */
export function decodeBuildCode(code: string): DecodedCode {
  const text = code.replace(/\s+/g, '');
  if (!text) throw new Error('there is no code');
  if ([...text].some((ch) => !CODE_ALPHABET.includes(ch))) throw new Error("that isn't a build code (it has characters codes never use)");
  // Monster codes (monsterCode.ts) start with M: never a build-code format letter.
  if (text[0] === 'M') throw new Error("that's a monster code: open it in Developer → Monster builder");
  if (text[0] !== FORMAT) throw new Error(/^[B-Z]$/.test(text[0]!) ? 'the code was made by a newer version of the simulator' : "that isn't a build code");
  const bits = fromText(text.slice(1));
  if (bits.length < CHECK_BITS + 5) throw new Error('the code is cut off');
  const body = bits.slice(0, -CHECK_BITS);
  if (new Reader(bits.slice(-CHECK_BITS)).get(CHECK_BITS) !== check(body)) throw new Error('the code is damaged or cut off (a character is missing or wrong)');
  const r = new Reader(body);
  const width = r.get(5);
  const version = r.uint();
  const [build, gear, pets, skins, battle, hasAccount] = [r.flag(), r.flag(), r.flag(), r.flag(), r.flag(), r.flag()];
  const out: Raw = { version };
  if (build) {
    if (r.flag()) out.name = r.str(width);
    if (r.flag()) out.hero = r.str(width);
    if (version >= 9 && r.flag()) out.partner_hero = r.str(width);
    if (r.flag()) {
      const n = r.uint();
      out.bag = { mask: Array.from({ length: n }, () => (r.flag() ? 1 : 0)) };
    }
    out.placements = Array.from({ length: r.uint() }, () => {
      const item = r.str(width);
      const x = r.cell();
      const y = r.cell();
      const rotation = r.get(2) * 90;
      const supply = r.flag();
      return { item, x, y, rotation, ...(supply ? { supply: true } : {}) };
    });
    const storage = Array.from({ length: r.uint() }, () => {
      const item = r.str(width);
      const x = r.int() / 256;
      const y = r.int() / 256;
      const rotation = r.get(2) * 90;
      const supply = r.flag();
      return { item, x, y, rotation, ...(supply ? { supply: true } : {}) };
    });
    if (storage.length) out.storage = storage;
    const enhanced = Array.from({ length: r.uint() }, () => ({ x: r.cell(), y: r.cell() }));
    if (enhanced.length) out.enhanced_cells = enhanced;
    if (r.flag()) out.detailed_stats = r.value(width);
  }
  if (gear) {
    const g: Raw = {};
    for (const slot of ['weapon', 'shield'] as const) g[slot] = r.flag() ? readGearRef(r, width) : null;
    for (const slot of ['rings', 'gloves'] as const) g[slot] = Array.from({ length: r.uint() }, () => readGearRef(r, width));
    out.gear = g;
  }
  if (pets)
    out.pets = Array.from({ length: r.uint() }, () => {
      const id = r.str(width);
      const active = r.flag();
      const kept = version >= 12 && r.flag() ? r.uint() : 0;
      return { id, active, ...(kept ? { kept } : {}) };
    });
  if (skins)
    out.skins = Array.from({ length: r.uint() }, () => {
      const id = r.str(width);
      const quest_done = r.flag();
      const forced = r.flag();
      return { id, quest_done, ...(forced ? { quest_forced: true } : {}) };
    });
  if (battle) {
    const b = r.value(width);
    if (b) out.battle = b;
  }
  const account = hasAccount ? ({ version, ...(r.value(width) as Raw) } as Raw) : null;
  if (r.at !== body.length) throw new Error('the code is damaged');
  return { version, parts: { build, gear, pets, skins, battle }, build: out, account };
}

/** Looks like a build code (one word of code characters starting with a format letter), not a file. */
export const looksLikeCode = (text: string) => /^[A-Z][0-9A-Za-z!"#$%&'()+,\-./;<=?[\]^{}]{4,}$/.test(text.replace(/\s+/g, ''));

/**
 * A code opened over the build that's open: the parts in the code replace those parts, the rest stays as it is
 * (a code without gear keeps my gear). Both are build files as layoutToBuildFile makes them.
 */
export function mergeCodeParts<T extends Raw>(current: T, fromCode: T, parts: CodeParts): T {
  const out: Raw = { ...current };
  const take = (keys: string[]) => {
    for (const k of keys) {
      if (fromCode[k] === undefined) delete out[k];
      else out[k] = fromCode[k];
    }
  };
  if (parts.build) take(['name', 'hero', 'partner_hero', 'bag', 'placements', 'storage', 'enhanced_cells', 'detailed_stats']);
  if (parts.gear) take(['gear']);
  if (parts.pets) take(['pets']);
  if (parts.skins) take(['skins']);
  if (parts.battle) take(['battle']);
  return out as T;
}
