/**
 * A Claude reading → monster submissions (the simulator's monster code) and a test link. Items are matched to the
 * game's items by name; enemy versions keep their own card numbers as custom items based on the game item.
 */
import type { GameData } from '../../src/engine/loader';
import { parseAbbrev } from '../../src/engine/numbers';
import { Rng } from '../../src/engine/rng';
import {
  type CustomMonsterItem,
  type MonsterCell,
  type MonsterGrade,
  type MonsterItemRef,
  type MonsterPlacement,
  type MonsterSubmission,
  MONSTER_BAG,
  coveredCells,
  emptyMonster,
  encodeMonsterCode,
  monsterHash,
  turnCells,
} from '../../src/engine/saves/monsterCode';
import type { Reading } from './extract';

/** Text compared loosely: case, spaces, punctuation and the wiki's _(…)_ markup ignored. */
const normText = (s: string) => s.toLowerCase().replace(/[_*()]/g, '').replace(/[^a-z0-9%]+/g, ' ').trim();

export const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

/** A game number as shown ("45.84M") → a number; undefined when missing or unreadable. */
export function shownNumber(s: string | null | undefined): number | undefined {
  if (s === null || s === undefined || !s.trim()) return undefined;
  try {
    const n = parseAbbrev(s.trim().replace(/,/g, ''));
    return Number.isFinite(n) ? n : undefined;
  } catch {
    return undefined;
  }
}

/** "B3" → {x: 1, y: 2}; null when off the 6 × 5 bag. */
export function parseCell(s: string): MonsterCell | null {
  const m = /^\s*([A-Fa-f])\s*([1-5])\s*$/.exec(s);
  return m ? { x: m[1]!.toUpperCase().charCodeAt(0) - 65, y: Number(m[2]) - 1 } : null;
}

function levenshtein(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]!;
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j]!;
      d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return d[b.length]!;
}

export interface NameMatch {
  id: string | null;
  /** Close to a game name but not equal: flagged for the owner, never fixed. */
  nearly?: string;
}

export function matchItem(data: GameData, name: string): NameMatch {
  const n = norm(name);
  if (!n) return { id: null };
  let best: { id: string; name: string; d: number } | null = null;
  for (const it of data.items.values()) {
    const m = norm(it.name);
    if (m === n) return { id: it.id };
    const d = levenshtein(m, n);
    if (d <= 2 && (!best || d < best.d)) best = { id: it.id, name: it.name, d };
  }
  return best ? { id: null, nearly: best.name } : { id: null };
}

/** Finds how a shape is turned and where it sits so it covers exactly these cells. */
export function fitShape(shape: readonly MonsterCell[], cells: readonly MonsterCell[]): { x: number; y: number; rotation: number } | null {
  const want = new Set(cells.map((c) => c.y * MONSTER_BAG.width + c.x));
  if (want.size !== shape.length) return null;
  const x = Math.min(...cells.map((c) => c.x));
  const y = Math.min(...cells.map((c) => c.y));
  for (const rotation of [0, 90, 180, 270]) {
    const got = coveredCells(shape, { x, y, rotation });
    if (got && got.length === want.size && got.every((c) => want.has(c))) return { x, y, rotation };
  }
  return null;
}

/** An item screenshot whose tapped item the bot found in the bag itself. */
export interface TappedItem {
  screenshot: number;
  /** Bag cells like "B2". */
  cells: string[];
}

/**
 * Puts the tapped items where their white outline is, instead of where Claude thought they were: each item screenshot
 * says what the item is, its outline says which cells it covers. Items nobody tapped stay as Claude read them, minus
 * the cells that turned out to belong to a tapped one.
 */
export function placeTapped(reading: Reading, tapped: readonly TappedItem[]): Reading {
  const cardNames = [...new Set(reading.items.map((i) => i.name))];
  const monsters = reading.monsters.map((m) => {
    let bag = m.bag;
    const placed = new Map<string, { item: string; cells: string[] }>();
    for (const t of tapped) {
      if (reading.monsters.length > 1 && !m.screenshots.includes(t.screenshot)) continue;
      const overlap = (b: { cells: string[] }) => b.cells.filter((c) => t.cells.includes(c.trim().toUpperCase())).length;
      const there = [...m.bag].sort((a, b) => overlap(b) - overlap(a))[0];
      // Its own card's name; for a second copy Claude didn't list again, the known item it saw there.
      const seen = there && overlap(there) && cardNames.some((n) => norm(n) === norm(there.item)) ? there.item : undefined;
      const item = reading.items.find((i) => i.screenshot === t.screenshot)?.name ?? seen ?? (cardNames.length === 1 ? cardNames[0] : undefined);
      if (!item) continue;
      placed.set([...t.cells].sort().join(), { item, cells: t.cells });
      bag = bag.flatMap((b) => {
        if (!overlap(b)) return [b];
        if (b.item.trim() === '?' || norm(b.item) === norm(item)) return [];
        const cells = b.cells.filter((c) => !t.cells.includes(c.trim().toUpperCase()));
        return cells.length ? [{ ...b, cells }] : [];
      });
    }
    return { ...m, bag: [...placed.values(), ...bag] };
  });
  return { ...reading, monsters };
}

export interface BuiltMonster {
  monster: MonsterSubmission;
  code: string;
  link: string;
  /** Problems for the submitter (missing cards, a bag that doesn't add up …). */
  problems: string[];
  /** Possible misspellings, for the owner only. */
  flags: string[];
  /** Read trait names / tooltips, left to right. */
  traits: Reading['monsters'][number]['traits'];
}

export interface BuildOptions {
  site: string;
  /** "66-1" etc., written in the code's notes. */
  label: string;
  /** Boss on a boss wave (from the chapter rules, not the screenshot); otherwise none. */
  grade?: MonsterGrade;
  junk: number | null;
}

/** Link to the simulator's Monster builder with the code loaded. */
export function monsterLink(site: string, code: string): string {
  return `${site.replace(/#.*$/, '')}${monsterHash(code)}`;
}

export function buildMonster(data: GameData, reading: Reading, index: number, opts: BuildOptions): BuiltMonster {
  const r = reading.monsters[index]!;
  const problems: string[] = [];
  const flags: string[] = [];
  const m: MonsterSubmission = emptyMonster();
  m.name = r.name.trim();
  if (!m.name) problems.push('I could not read the monster name. Send the enemy bag with no tooltip open.');
  if (opts.grade) m.grade = opts.grade;
  m.hp = shownNumber(r.hp);
  if (m.hp === undefined) problems.push(`I could not read ${m.name || 'the monster'}'s HP. Send its enemy bag.`);
  m.combat_power = shownNumber(r.power);
  const traitText = r.traits.map((t) => t.name ?? t.tooltip ?? '?').join(', ');
  m.notes = [opts.label, traitText && `Traits: ${traitText}`].filter(Boolean).join(' · ');

  const customIndex = new Map<string, number>();
  const cardFor = (name: string) => reading.items.find((it) => norm(it.name) === norm(name));
  for (const entry of r.bag) {
    const cells = entry.cells.map(parseCell);
    if (!cells.length || cells.some((c) => !c)) {
      problems.push(`I could not place ${entry.item} (cells ${entry.cells.join(' ')}).`);
      continue;
    }
    const at = cells as MonsterCell[];
    // Junk is never read from the screenshots (owner: only the count matters); it's placed below.
    if (norm(entry.item) === 'junk') continue;
    const key = norm(entry.item);
    let idx = customIndex.get(key);
    if (idx === undefined) {
      const match = matchItem(data, entry.item);
      // No "maybe you meant X" flag: enemy items are new by nature, and player items aren't a reference for them (owner).
      const card = cardFor(entry.item);
      if (!card) problems.push(`Send a screenshot of ${entry.item} (tap it in the enemy bag).`);
      // Built from what the screenshots show only: the player's item of the same name is not a reference (owner),
      // it's just noted as based_on.
      const base: CustomMonsterItem = { name: entry.item, shape: normalise(at), dots: [], tags: [], ...(match.id ? { based_on: match.id } : {}) };
      const item: CustomMonsterItem = { ...base, name: card?.name ?? base.name };
      if (card) {
        if (card.rarity) item.rarity = card.rarity.toLowerCase();
        const dmg = shownNumber(card.damage);
        if (dmg !== undefined) item.damage = dmg;
        if (card.cooldown !== null) item.cooldown = card.cooldown;
        if (card.accuracy !== null) item.accuracy = card.accuracy;
        if (card.crit_chance !== null) item.crit_chance = card.crit_chance;
        if (card.hits !== null) item.hits = card.hits;
        if (card.tags.length) item.tags = card.tags.map((t) => t.toLowerCase().replace(/\s+/g, '_'));
        if (card.effect_text) item.effect_text = card.effect_text;
        // For the owner (mod channel): text Claude found confusing, and enemy text that differs from the game item's.
        if (card.unclear) flags.push(`Unclear text on ${card.name}: "${card.effect_text ?? ''}" (${card.unclear})`);
        const extra: Record<string, unknown> = {};
        const block = shownNumber(card.block);
        if (block !== undefined) extra.block = block;
        if (card.uses_per_battle !== null) extra.uses_per_battle = card.uses_per_battle;
        if (Object.keys(extra).length) item.extra = extra;
      }
      idx = m.custom_items.push(item) - 1;
      customIndex.set(key, idx);
    }
    const ref: MonsterItemRef = { kind: 'custom', index: idx };
    const shape = m.custom_items[idx]!.shape;
    const fit = fitShape(shape, at);
    if (fit) {
      m.placements.push({ item: ref, ...fit, cells: coveredCells(shape, fit)! });
    } else {
      problems.push(`${entry.item} doesn't fit the cells I read (${entry.cells.join(' ')}); check it in the test link.`);
      const x = Math.min(...at.map((c) => c.x));
      const y = Math.min(...at.map((c) => c.y));
      const cells = coveredCells(shape, { x, y, rotation: 0 });
      if (cells) m.placements.push({ item: ref, x, y, rotation: 0, cells });
    }
  }
  // Junk: the player's count, as 1x1 Junk in random free cells (seeded by the chapter-wave, so a re-read gives the same bag).
  if (opts.junk) {
    const rng = new Rng(`junk ${opts.label}`);
    for (let i = 0; i < opts.junk; i++) {
      const free = freeCells(m.placements);
      if (!free.length) break;
      const cell = free[rng.int(free.length)]!;
      m.placements.push({ item: { kind: 'game', id: 'junk' }, x: cell % MONSTER_BAG.width, y: Math.floor(cell / MONSTER_BAG.width), rotation: 0, cells: [cell] });
    }
  }
  const overlap = overlaps(m.placements);
  if (overlap) problems.push(`Two items overlap at ${overlap}; check the test link.`);
  const code = encodeMonsterCode(m);
  return { monster: m, code, link: monsterLink(opts.site, code), problems, flags, traits: r.traits };
}

function normalise(cells: readonly MonsterCell[]): MonsterCell[] {
  return turnCells(cells, [], 0).cells;
}

function freeCells(ps: readonly MonsterPlacement[]): number[] {
  const used = new Set(ps.flatMap((p) => p.cells));
  return Array.from({ length: MONSTER_BAG.width * MONSTER_BAG.height }, (_, i) => i).filter((i) => !used.has(i));
}

function overlaps(ps: readonly MonsterPlacement[]): string | null {
  const seen = new Set<number>();
  for (const p of ps)
    for (const c of p.cells) {
      if (seen.has(c)) return `${String.fromCharCode(65 + (c % MONSTER_BAG.width))}${Math.floor(c / MONSTER_BAG.width) + 1}`;
      seen.add(c);
    }
  return null;
}
