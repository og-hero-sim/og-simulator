/** Chapter rules from config.yaml: how many waves, which kind, 25-chapter twins, and the missing list. */
import type { BotConfig } from './config';

type Rules = BotConfig['chapters'];
export type ChapterKind = 'tutorial' | 'boss_rush' | 'gauntlet' | 'normal';

export interface ChapterWave {
  chapter: number;
  wave: number;
}

export const keyOf = (cw: ChapterWave) => `${cw.chapter}-${cw.wave}`;

export function isBossRush(r: Rules, ch: number): boolean {
  const b = r.boss_rush;
  return b.chapters.includes(ch) || (ch >= b.from && ch % b.every === 0);
}

/** Gauntlet chapters: the config's list plus any learned from submissions (and their twins). */
export function isGauntlet(r: Rules, ch: number, learned: Iterable<number> = []): boolean {
  const all = new Set([...r.gauntlet.chapters, ...learned]);
  if (all.has(ch)) return true;
  return twins(r, ch).some((t) => all.has(t));
}

export function kindOf(r: Rules, ch: number, learnedGauntlets: Iterable<number> = []): ChapterKind {
  if (r.tutorial.chapters.includes(ch)) return 'tutorial';
  if (isBossRush(r, ch)) return 'boss_rush';
  if (isGauntlet(r, ch, learnedGauntlets)) return 'gauntlet';
  return 'normal';
}

/** A boss wave: every wave of a boss rush, waves 4, 8 and 12 elsewhere (the intro chapter: its own list). */
export function isBossWave(r: Rules, cw: ChapterWave): boolean {
  if (r.tutorial.chapters.includes(cw.chapter)) return r.boss_waves.tutorial.includes(cw.wave);
  if (isBossRush(r, cw.chapter)) return true;
  return cw.wave % r.boss_waves.every === 0;
}

export function wavesIn(r: Rules, ch: number): number {
  if (r.tutorial.chapters.includes(ch)) return r.tutorial.waves;
  if (isBossRush(r, ch)) return r.boss_rush.waves;
  return r.normal_waves;
}

export function validChapterWave(r: Rules, cw: ChapterWave): string | null {
  const { chapter, wave } = cw;
  if (!Number.isInteger(chapter) || chapter < r.first || chapter > r.last)
    return `**Chapter ${chapter} does not exist.** Chapters go from ${r.first} to ${r.last}.`;
  const n = wavesIn(r, chapter);
  if (!Number.isInteger(wave) || wave < 1 || wave > n) {
    const why = r.tutorial.chapters.includes(chapter) ? ' (a short intro chapter)' : isBossRush(r, chapter) ? ' (a boss rush chapter)' : '';
    return `**${chapter}-${wave} does not exist.** Chapter ${chapter}${why} only has ${n} rounds, 1 to ${n}.`;
  }
  return null;
}

/** "66-1", "66 - 1", "ch66 w1", "66/1" → {66, 1}; null when it isn't one. */
export function parseChapterWave(text: string): ChapterWave | null {
  const m = /^\s*(?:ch(?:apter)?\.?\s*)?(\d{1,3})\s*(?:[-/–]|\s+w(?:ave)?\.?)\s*(\d{1,2})\s*$/i.exec(text);
  if (!m) return null;
  return { chapter: Number(m[1]), wave: Number(m[2]) };
}

/** Chapters with the same monsters (every `length` chapters inside one cycle block), not counting itself. */
export function twins(r: Rules, ch: number): number[] {
  const block = r.cycles.find((c) => ch >= c.from && ch <= c.to);
  if (!block) return [];
  const out: number[] = [];
  for (let c = block.from + ((ch - block.from) % block.length); c <= block.to; c += block.length) if (c !== ch) out.push(c);
  return out;
}

/** Twins that have the same wave (boss rush and normal chapters differ in waves, so the wave must exist there). */
export function twinWaves(r: Rules, cw: ChapterWave): ChapterWave[] {
  return twins(r, cw.chapter)
    .filter((c) => cw.wave <= wavesIn(r, c))
    .map((c) => ({ chapter: c, wave: cw.wave }));
}

/** Every chapter-wave in the game, in order. */
export function allChapterWaves(r: Rules): ChapterWave[] {
  const out: ChapterWave[] = [];
  for (let c = r.first; c <= r.last; c++) for (let w = 1; w <= wavesIn(r, c); w++) out.push({ chapter: c, wave: w });
  return out;
}

export interface DuplicateCheck {
  /** Exact chapter-wave already documented: refuse. */
  exact: boolean;
  /** Documented twins (same monsters, other chapter): warn and link. */
  twins: ChapterWave[];
}

export function checkDuplicate(r: Rules, cw: ChapterWave, documented: ReadonlySet<string>): DuplicateCheck {
  return { exact: documented.has(keyOf(cw)), twins: twinWaves(r, cw).filter((t) => documented.has(keyOf(t))) };
}

/**
 * The missing list, grouped by chapter: "12: 1-4, 7, 9-12". A chapter-wave counts as covered when it, or a twin
 * with the same wave, is documented (its monster is known, only the scaling differs).
 */
export function missingList(r: Rules, documented: ReadonlySet<string>, opts: { countTwins?: boolean } = {}): { chapter: number; waves: number[] }[] {
  const out: { chapter: number; waves: number[] }[] = [];
  for (let c = r.first; c <= r.last; c++) {
    const waves: number[] = [];
    for (let w = 1; w <= wavesIn(r, c); w++) {
      const cw = { chapter: c, wave: w };
      const done = documented.has(keyOf(cw)) || (opts.countTwins !== false && twinWaves(r, cw).some((t) => documented.has(keyOf(t))));
      if (!done) waves.push(w);
    }
    if (waves.length) out.push({ chapter: c, waves });
  }
  return out;
}

/** [1,2,3,5,7,8] → "1-3, 5, 7-8". */
export function compactRanges(ns: readonly number[]): string {
  const parts: string[] = [];
  let i = 0;
  while (i < ns.length) {
    let j = i;
    while (j + 1 < ns.length && ns[j + 1] === ns[j]! + 1) j++;
    parts.push(j === i ? `${ns[i]}` : `${ns[i]}-${ns[j]}`);
    i = j + 1;
  }
  return parts.join(', ');
}

/** Which burst (1-based) and position in it (1-4) a gauntlet wave is. */
export function gauntletSlot(r: Rules, wave: number): { burst: number; position: number; isLast: boolean } {
  const n = r.gauntlet.burst;
  const position = ((wave - 1) % n) + 1;
  return { burst: Math.floor((wave - 1) / n) + 1, position, isLast: position === n };
}
