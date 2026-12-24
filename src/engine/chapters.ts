/**
 * Chapters (config `chapters`; the owner 2026-10-20, updated 2026-12-13): 225 chapters. A chapter's waves are laid
 * out on the in-game wave map in rows of `line_length` (4) waves, which the owner calls "lines", with a boss at the end
 * of each line (waves 4, 8 and 12). Boss Rush chapters (`boss_rush`: chapter 6, then every 5th from 10) have `boss_enemies` bosses (one line).
 * The intro chapter(s) are shorter. Inside each cycle (10-150, then a new cycle 151-225) a chapter has the same
 * monsters and items as the chapter `length` (25) before it; only raw power and some item values scale. Which
 * enemies a chapter has isn't entered yet, so every chapter is "unknown" for now.
 */
import type { GameData } from './loader';
import type { LayoutData } from './model';

export interface ChapterInfo {
  number: number;
  /** How many enemies (waves) it has: 12, 5 in a Boss Rush, fewer in the intro chapter. */
  enemies: number;
  /** A Boss Rush chapter: every enemy is a boss. */
  bossChapter: boolean;
  /** The earlier chapter in the same cycle with the same enemies (other base stats), if any. */
  sameAs: number | null;
  /** Its enemies are entered (none are yet). */
  known: boolean;
  /** The waves, numbered from 1, split into lines; the last wave of each line is a boss. */
  lines: number[][];
}

export function chapterInfo(data: GameData, n: number): ChapterInfo {
  const c = data.config!.chapters;
  const number = Math.max(1, Math.min(c.count, Math.round(n)));
  const intro = c.intro.chapters.includes(number);
  const br = c.boss_rush;
  const bossChapter = !intro && (br.chapters.includes(number) || (br.every > 0 && number >= br.from && number % br.every === 0));
  // The first chapter of its cycle at the same position: same enemies, other base stats.
  const cycle = c.cycles.find((y) => number >= y.from && number <= y.to && y.length > 0);
  const first = cycle ? cycle.from + ((number - cycle.from) % cycle.length) : number;
  const enemies = intro ? c.intro.enemies : bossChapter ? c.boss_enemies : c.enemies;
  // A Boss Rush is one line of bosses.
  const per = bossChapter ? enemies : intro ? c.intro.line_length : c.line_length;
  const lines: number[][] = [];
  for (let w = 1; w <= enemies; w += per) lines.push(Array.from({ length: Math.min(per, enemies - w + 1) }, (_, i) => w + i));
  return { number, enemies, bossChapter, sameAs: first !== number ? first : null, known: false, lines };
}

/** Whether wave `wave` of chapter `info` is a boss: the last wave of a line, and every wave of a Boss Rush. */
export function isBossWave(info: ChapterInfo, wave: number): boolean {
  return info.bossChapter || info.lines.some((l) => l[l.length - 1] === wave);
}

/** The battle modes that are played in a chapter. */
const CHAPTER_MODES: readonly string[] = ['stage', 'boss_rush', 'gauntlet'];

/**
 * The round a battle is in, for limits that grow with it (config pets.lasting_spawns.round: the wave or the
 * chapter). Null when there's no telling: outside chapters, or a full playthrough (every wave).
 */
export function roundOf(data: GameData, battle: LayoutData['battle'] | null): { kind: 'wave' | 'chapter'; number: number } | null {
  const kind = data.config!.pets.lasting_spawns.round;
  if (kind === 'none' || !battle || !CHAPTER_MODES.includes(battle.mode)) return null;
  if (kind === 'chapter') return { kind, number: battle.chapter?.number ?? 1 };
  return battle.chapter?.play === 'playthrough' ? null : { kind, number: battle.chapter?.fight ?? 1 };
}
