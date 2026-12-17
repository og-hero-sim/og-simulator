/**
 * Monster builder (user, 2026-12-12): what the page does to a monster submission, kept apart from React so it can
 * be tested. The submission itself and its code are in engine/saves/monsterCode.ts.
 */
import type { GameData } from '../../engine/loader';
import {
  type CustomMonsterItem,
  type MonsterCell,
  type MonsterItemRef,
  type MonsterSubmission,
  MONSTER_BAG,
  coveredCells,
} from '../../engine/saves/monsterCode';

export const LOCAL_KEY = 'og-sim:monster-draft';
/** The draft that was open when a monster link replaced it (so it can be brought back). */
export const BEFORE_LINK_KEY = 'og-sim:monster-draft:before-link';

/**
 * A monster test link (the Discord bot posts these, 2026-12-12): `…#monster=<code>`, the code URL-escaped.
 * Returns the code, or null when the address isn't one.
 */
export function monsterCodeFromHash(hash: string): string | null {
  const m = /^#monster=(.+)$/.exec(hash);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]!);
  } catch {
    return null;
  }
}

/** A fresh custom item: one cell, a weapon until the player says otherwise. */
export const blankCustomItem = (n: number): CustomMonsterItem => ({ name: `Item ${n}`, rarity: 'common', shape: [{ x: 0, y: 0 }], dots: [], tags: ['weapon'], cooldown: 2, accuracy: 85 });

/** A custom item copied from a game item: its shape, tags and text; numbers are left for the player to fill in from the game. */
export function customFromGame(data: GameData, id: string): CustomMonsterItem | null {
  const it = data.items.get(id);
  if (!it?.shape) return null;
  return {
    name: it.name,
    rarity: it.rarity,
    shape: it.shape.map((c) => ({ ...c })),
    dots: (it.dots ?? []).map((c) => ({ ...c })),
    tags: [...it.tags],
    ...(it.stats.cooldown !== undefined ? { cooldown: it.stats.cooldown } : {}),
    ...(it.stats.accuracy !== undefined ? { accuracy: it.stats.accuracy } : {}),
    ...(it.stats.hits !== undefined ? { hits: it.stats.hits } : {}),
    effect_text: it.effect_text,
    ...(it.effects.length ? { effects: structuredClone(it.effects) as unknown[] } : {}),
    based_on: it.id,
  };
}

export function shapeOf(m: MonsterSubmission, data: GameData, ref: MonsterItemRef): { cells: MonsterCell[]; dots: MonsterCell[] } | null {
  if (ref.kind === 'custom') {
    const c = m.custom_items[ref.index];
    return c && c.shape.length ? { cells: c.shape, dots: c.dots } : null;
  }
  const it = data.items.get(ref.id) ?? data.gear.get(ref.id);
  return it?.shape ? { cells: it.shape, dots: it.dots ?? [] } : null;
}

export function nameOf(m: MonsterSubmission, data: GameData, ref: MonsterItemRef): string {
  if (ref.kind === 'custom') return m.custom_items[ref.index]?.name || `Custom item ${ref.index + 1}`;
  return data.items.get(ref.id)?.name ?? data.gear.get(ref.id)?.name ?? ref.id;
}

const sameRef = (a: MonsterItemRef, b: MonsterItemRef) => (a.kind === 'custom' ? b.kind === 'custom' && a.index === b.index : b.kind === 'game' && a.id === b.id);

/** Which placement covers each bag cell (-1 = empty). */
export function occupancy(m: MonsterSubmission): number[] {
  const out = Array<number>(m.bag.width * m.bag.height).fill(-1);
  m.placements.forEach((p, i) => p.cells.forEach((c) => (out[c] = i)));
  return out;
}

/** Distinct colours for placed items, so each one stands out from its neighbours (user, 2026-12-13: "color code this stuff"). Dark enough for white text. */
export const PLACEMENT_COLORS = ['#2f6fdb', '#c2413b', '#2b8a3e', '#b7791f', '#7c4dd6', '#c2417f', '#1a8a99', '#d0642a', '#5c7a1f', '#8a5a2b'];

/** One colour per placed item: the next unused colour, never the same as an item it touches. */
export function placementColors(m: MonsterSubmission): string[] {
  const occ = occupancy(m);
  const w = m.bag.width;
  const out: string[] = [];
  m.placements.forEach((p, i) => {
    const near = new Set<string>();
    for (const c of p.cells) {
      const [x, y] = [c % w, Math.floor(c / w)];
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= m.bag.height) continue;
        const o = occ[ny * w + nx]!;
        if (o >= 0 && o < i) near.add(out[o]!);
      }
    }
    const n = PLACEMENT_COLORS.length;
    let pick = PLACEMENT_COLORS[i % n]!;
    for (let k = 0; k < n && near.has(pick); k++) pick = PLACEMENT_COLORS[(i + k + 1) % n]!;
    out.push(pick);
  });
  return out;
}

/** Cells an item would cover there, and why it can't go there (off the bag, on another item). */
export function tryPlace(m: MonsterSubmission, data: GameData, ref: MonsterItemRef, at: { x: number; y: number; rotation: number }, ignore = -1): { cells: number[]; problem: string | null } {
  const shape = shapeOf(m, data, ref);
  if (!shape) return { cells: [], problem: 'This item has no shape yet.' };
  const cells = coveredCells(shape.cells, at, m.bag);
  if (!cells) return { cells: [], problem: 'It doesn\'t fit there: part of it is off the bag.' };
  const occ = occupancy(m);
  if (cells.some((c) => occ[c] !== -1 && occ[c] !== ignore)) return { cells, problem: 'Another item is in the way.' };
  return { cells, problem: null };
}

export function place(m: MonsterSubmission, data: GameData, ref: MonsterItemRef, at: { x: number; y: number; rotation: number }): MonsterSubmission | string {
  const t = tryPlace(m, data, ref, at);
  if (t.problem) return t.problem;
  return { ...m, placements: [...m.placements, { item: ref, x: at.x, y: at.y, rotation: at.rotation, cells: t.cells }] };
}

/** Move or turn a placed item (null: it doesn't fit there). */
export function movePlacement(m: MonsterSubmission, data: GameData, i: number, at: { x: number; y: number; rotation: number }): MonsterSubmission | string {
  const p = m.placements[i];
  if (!p) return m;
  const t = tryPlace(m, data, p.item, at, i);
  if (t.problem) return t.problem;
  return { ...m, placements: m.placements.map((q, j) => (j === i ? { ...q, ...at, cells: t.cells } : q)) };
}

export const removePlacement = (m: MonsterSubmission, i: number): MonsterSubmission => ({ ...m, placements: m.placements.filter((_, j) => j !== i) });

/** Delete a custom item: its copies leave the bag and later custom items move down one number. */
export function removeCustomItem(m: MonsterSubmission, index: number): MonsterSubmission {
  return {
    ...m,
    custom_items: m.custom_items.filter((_, j) => j !== index),
    placements: m.placements
      .filter((p) => !(p.item.kind === 'custom' && p.item.index === index))
      .map((p) => (p.item.kind === 'custom' && p.item.index > index ? { ...p, item: { kind: 'custom' as const, index: p.item.index - 1 } } : p)),
  };
}

/**
 * Change a custom item. When its shape changes, its copies in the bag are laid out again where they stand; a copy
 * that no longer fits is taken out (`removed` says how many).
 */
export function updateCustomItem(m: MonsterSubmission, data: GameData, index: number, next: CustomMonsterItem): { monster: MonsterSubmission; removed: number } {
  let out: MonsterSubmission = { ...m, custom_items: m.custom_items.map((c, j) => (j === index ? next : c)) };
  const ref: MonsterItemRef = { kind: 'custom', index };
  let removed = 0;
  for (let i = out.placements.length - 1; i >= 0; i--) {
    const p = out.placements[i]!;
    if (!sameRef(p.item, ref)) continue;
    const r = movePlacement(out, data, i, { x: p.x, y: p.y, rotation: p.rotation });
    if (typeof r === 'string') {
      out = removePlacement(out, i);
      removed++;
    } else out = r;
  }
  return { monster: out, removed };
}

export interface MonsterIssue {
  level: 'error' | 'warning';
  text: string;
}

/** What to fix before sending (errors) or check (warnings). */
export function monsterIssues(m: MonsterSubmission, data: GameData): MonsterIssue[] {
  const out: MonsterIssue[] = [];
  if (!m.name.trim()) out.push({ level: 'error', text: 'Give the monster its name.' });
  if (m.hp === undefined) out.push({ level: 'error', text: 'Add its HP.' });
  if (!m.placements.length) out.push({ level: 'error', text: 'Put its items in the bag.' });
  const weaponDamage = m.custom_items.some((c, i) => c.damage !== undefined && m.placements.some((p) => p.item.kind === 'custom' && p.item.index === i));
  if (weaponDamage && m.combat_power === undefined) out.push({ level: 'error', text: 'Add its combat power: weapon damage is read against it.' });
  m.custom_items.forEach((c, i) => {
    if (!c.name.trim()) out.push({ level: 'error', text: `Custom item ${i + 1} needs a name.` });
    if (!c.shape.length) out.push({ level: 'error', text: `${c.name || `Custom item ${i + 1}`} needs a shape.` });
    if (!m.placements.some((p) => p.item.kind === 'custom' && p.item.index === i)) out.push({ level: 'warning', text: `${c.name || `Custom item ${i + 1}`} isn't in the bag.` });
  });
  for (const p of m.placements) if (p.item.kind === 'game' && !data.items.has(p.item.id) && !data.gear.has(p.item.id)) out.push({ level: 'warning', text: `"${p.item.id}" isn't an item this simulator knows.` });
  if (m.bag.width !== MONSTER_BAG.width || m.bag.height !== MONSTER_BAG.height) out.push({ level: 'warning', text: `The bag is ${m.bag.width}×${m.bag.height}, not the usual 6×5.` });
  return out;
}
