/**
 * Arena puzzle codes: a whole build for an arena puzzle as one line, to copy from the site into Discord.
 *
 *   OGA1.<seed>.<check>.<build>
 *
 * The build is written with the build codes' table of ids (saves/codeTable.ts, which only ever grows): three characters per id.
 */
import type { GameData } from '../loader';
import { ID_WIDTH as WIDTH, idCode, idOf, readSlot, slotCode } from '../saves/idCode';
import type { ArenaDraws } from './draw';
import { type ArenaPuzzle, arenaCheck, arenaPuzzle } from './puzzle';
import { type ArenaEntry, type Placement, RANDOM, entryIssues, limitsOf } from './league';
import { playIssues } from './realism';

const HEAD = 'OGA1';
export const ARENA_CODE = /OGA1\.[a-z0-9-]{1,40}\.[a-z0-9]{1,8}\.[a-z0-9-]+/;

/** hero - weapon shield - rings - gloves - mythic flags - pets - links - items (- blessings - skins, when there are any); "zzz" stands for an empty weapon or shield, and among the items for an enhanced slot. */
export function encodeEntry(e: ArenaEntry): string {
  const ids = (xs: readonly string[]) => xs.map(idCode).join('');
  const one = (x: string | null) => (x ? idCode(x) : 'zzz');
  return [idCode(e.hero), one(e.gear.weapon) + one(e.gear.shield), ids(e.gear.rings), ids(e.gear.gloves), ids(e.mythic), ids(e.pets), ids(e.links), [...e.placements.map((p) => idCode(p.item) + p.x.toString(36) + p.y.toString(36) + p.rotation / 90), ...(e.slots ?? []).map(slotCode)].join(''), ...(e.blessings?.length || e.skins?.length ? [ids(e.blessings ?? []), ids(e.skins ?? [])] : [])].join('-');
}

export function decodeEntry(text: string): ArenaEntry | null {
  const parts = text.split('-');
  if (parts.length !== 8 && parts.length !== 10) return null;
  let bad = false;
  const id = (s: string) => {
    const v = idOf(s);
    if (!v) bad = true;
    return v ?? '';
  };
  const chunks = (s: string, n: number) => {
    if (s.length % n) bad = true;
    return s.match(new RegExp(`.{${n}}`, 'g')) ?? [];
  };
  const ids = (s: string) => chunks(s, WIDTH).map(id);
  const [weapon, shield] = chunks(parts[1]!, WIDTH).map((s) => (s === 'zzz' ? null : id(s)));
  const all = chunks(parts[7]!, WIDTH + 3);
  const slots = all.flatMap((s) => readSlot(s) ?? []);
  const placements = all.filter((s) => !readSlot(s)).map((s, i): Placement => {
    const [x, y, turns] = [...s.slice(WIDTH)].map((c) => parseInt(c, 36)) as [number, number, number];
    if (turns > 3) bad = true;
    return { id: `p${i + 1}`, item: id(s.slice(0, WIDTH)), x, y, rotation: (turns * 90) as Placement['rotation'], supply: false };
  });
  const [blessings, skins] = [ids(parts[8] ?? ''), ids(parts[9] ?? '')];
  const e: ArenaEntry = { hero: id(parts[0]!), gear: { weapon: weapon ?? null, shield: shield ?? null, rings: ids(parts[2]!), gloves: ids(parts[3]!) }, mythic: ids(parts[4]!), pets: ids(parts[5]!), links: ids(parts[6]!), placements, ...(blessings.length ? { blessings } : {}), ...(skins.length ? { skins } : {}), ...(slots.length ? { slots } : {}) };
  return bad || !placements.length || placements.length > 60 ? null : e;
}

export const encodeArena = (p: ArenaPuzzle, e: ArenaEntry): string => [HEAD, p.seed, arenaCheck(p), encodeEntry(e)].join('.');

const BUILD_HEAD = 'OGL1';
export const LEAGUE_BUILD_CODE = /^OGL1\.[a-z0-9]{1,20}\.[a-z0-9-]+$/;
/** A build to look at in its league, without a puzzle: OGL1.<league>.<build>. It keeps working when the league's builds change. */
export const encodeLeagueBuild = (league: string, e: ArenaEntry): string => [BUILD_HEAD, league, encodeEntry(e)].join('.');

/** How realistic it is doesn't matter here: the best builds with any items have links too. */
export function decodeLeagueBuild(data: GameData, code: string): { league: string; entry: ArenaEntry } | null {
  if (!LEAGUE_BUILD_CODE.test(code)) return null;
  const [, league, build] = code.split('.') as [string, string, string];
  const limits = league === RANDOM ? null : limitsOf(data, league);
  const entry = decodeEntry(build);
  return limits && entry && !entryIssues(data, limits, entry).length ? { league, entry } : null;
}

export type ReadArena = { ok: true; puzzle: ArenaPuzzle; entry: ArenaEntry } | { ok: false; why: 'unreadable' | 'changed' | 'does_not_fit'; issues?: string[] };

/** Reads a code and checks the build against the league: nothing in a code can give it more stars or Mythic gear. */
export function decodeArena(data: GameData, code: string, draws?: ArenaDraws): ReadArena {
  const [head, seed, check, build] = (ARENA_CODE.exec(code.trim().toLowerCase().replace(/^.*?oga1\./s, 'OGA1.'))?.[0] ?? '').split('.');
  if (head !== HEAD || !seed || !check || !build) return { ok: false, why: 'unreadable' };
  const entry = decodeEntry(build);
  if (!entry) return { ok: false, why: 'unreadable' };
  const puzzle = arenaPuzzle(data, seed, draws);
  if (!puzzle || arenaCheck(puzzle) !== check) return { ok: false, why: 'changed' };
  const issues = playIssues(data, puzzle.limits, entry);
  return issues.length ? { ok: false, why: 'does_not_fit', issues } : { ok: true, puzzle, entry };
}
