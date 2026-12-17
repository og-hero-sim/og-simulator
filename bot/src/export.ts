/**
 * Approved monsters → entries for data/chapter_monsters.yaml, appended to the file's text (its comments stay).
 * The GitHub side is in github.ts; this file only builds the text, so it's testable without the network.
 */
import { stringify } from 'yaml';
import { ChapterMonsterSchema, type ChapterMonster } from '../../src/engine/model';
import { decodeMonsterCode } from '../../src/engine/saves/monsterCode';
import type { ItemNote, StoredMonster } from './store';

const COLS = 'ABCDEF';
const cellName = (i: number, width: number) => `${COLS[i % width]}${Math.floor(i / width) + 1}`;
/** A number as the game writes it, without losing digits (45840000 → "45.84M"; formatShown rounds to 3). */
export function exact(n: number): string | number {
  for (const [div, suf] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']] as const) {
    if (Math.abs(n) >= div) {
      const v = Number((n / div).toFixed(4));
      if (Math.abs(v * div - n) < 1e-6 * Math.abs(n)) return `${v}${suf}`;
    }
  }
  return n;
}
const shown = (n: number | null | undefined) => (n === null || n === undefined ? undefined : exact(n));

export const entryId = (chapter: number, wave: number) => `ch${String(chapter).padStart(3, '0')}_w${String(wave).padStart(2, '0')}`;

/** Ids already in the file ("- id: ch066_w01" lines). */
export function idsIn(text: string): Set<string> {
  return new Set([...text.matchAll(/^- id: (\S+)\s*$/gm)].map((m) => m[1]!));
}

export function toEntry(row: StoredMonster, gauntlet: boolean, taken: Set<string>, notes: readonly ItemNote[] = []): ChapterMonster {
  const noteFor = (name: string) => notes.find((n) => n.item.toLowerCase() === name.toLowerCase());
  const { monster } = decodeMonsterCode(row.code);
  let id = entryId(row.chapter, row.wave);
  for (let n = 2; taken.has(id); n++) id = `${entryId(row.chapter, row.wave)}_${n}`;
  taken.add(id);
  const width = monster.bag.width;
  const bag = monster.placements.map((p) => ({
    item: p.item.kind === 'game' ? p.item.id : monster.custom_items[p.item.index]?.name ?? '?',
    cells: p.cells.map((c) => cellName(c, width)),
  }));
  const custom_items = monster.custom_items.map((c) => ({
    name: c.name,
    ...(c.rarity ? { rarity: c.rarity } : {}),
    ...(c.based_on ? { based_on: c.based_on } : {}),
    ...(c.damage !== undefined ? { damage: exact(c.damage) } : {}),
    ...(c.cooldown !== undefined ? { cooldown: c.cooldown } : {}),
    ...(c.accuracy !== undefined ? { accuracy: c.accuracy } : {}),
    ...(c.crit_chance !== undefined ? { crit_chance: c.crit_chance } : {}),
    ...(c.hits !== undefined ? { hits: c.hits } : {}),
    tags: c.tags,
    ...(c.effect_text ? { effect_text: c.effect_text } : {}),
    ...(noteFor(c.name) ? { unclear: noteFor(c.name)!.unclear } : {}),
    ...(noteFor(c.name)?.explanation ? { explanation: `${noteFor(c.name)!.explanation} (${noteFor(c.name)!.explained_by ?? 'moderator'})` } : {}),
  }));
  const entry = {
    id,
    chapter: row.chapter,
    wave: row.wave,
    name: row.name || monster.name || '?',
    ...(monster.grade ? { grade: monster.grade } : {}),
    ...(shown(row.hp) ? { hp: shown(row.hp) } : {}),
    ...(shown(row.power) ? { power: shown(row.power) } : {}),
    ...(row.power_estimated ? { power_estimated: true } : {}),
    ...(monster.block ? { block: exact(monster.block) } : {}),
    ...(gauntlet ? { gauntlet: true } : {}),
    bag,
    custom_items,
    code: row.code,
    source: 'discord_submission' as const,
    submission: row.submission_id,
    verified: false,
    ...(row.reviewer ? { notes: `Approved by ${row.reviewer} on Discord.` } : {}),
  };
  // Never write something the site's loader would refuse (that would break the deploy).
  return ChapterMonsterSchema.parse(entry);
}

/** The file with the new entries added at the end. */
export function appendEntries(fileText: string, entries: ChapterMonster[]): string {
  if (!entries.length) return fileText;
  const body = stringify(entries, { lineWidth: 0 }).trimEnd();
  const base = fileText.endsWith('\n') || !fileText ? fileText : `${fileText}\n`;
  return `${base}\n${body}\n`;
}

/** One line per monster for the PR description and the !pending list. */
export function describe(rows: StoredMonster[]): string[] {
  return rows.map((r) => `${r.chapter}-${r.wave} ${r.name || '?'} · HP ${shown(r.hp) ?? '?'} · Power ${shown(r.power) ?? '?'}${r.power_estimated ? ' (est.)' : ''} · submission #${r.submission_id}`);
}
