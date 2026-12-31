/**
 * Draws tomorrow's arena puzzles from the build ladder (owner, 2026-12-31; the rules are in src/engine/arena/draw.ts). In the evening
 * (UTC) the top of each weight class fights each other once with the league's account, because a build's Elo comes from its own stars
 * and levels. Then the target and the opponents are drawn, and that's the day's puzzle: nothing on the ladder changes it any more.
 */
import type { GameData } from '../../src/engine/loader';
import type { OwnBuild } from '../../src/engine/arena/account';
import { type ArenaDraws, type Candidate, candidatesOf, drawFrom, readDraws } from '../../src/engine/arena/draw';
import { RANDOM, arenaRules, leagueList } from '../../src/engine/arena/league';
import { arenaDailySeed } from '../../src/engine/arena/puzzle';
import type { BotConfig } from './config';
import type { LadderJob } from './ladder-job';
import type { Store } from './store';

const DAYS = 'ladder:draws';
const WORK = 'ladder:drawing';
/** Links and codes of the last days keep working. */
const KEEP_DAYS = 8;
const DAY_MS = 86_400_000;

interface Drawing {
  day: string;
  leagues: Record<string, { from: Candidate[]; /** Win shares by "i|j". */ won: Record<string, number> }>;
}
/** The ladder's builds that have fought everyone, best first. */
export interface Ranked {
  name: string;
  by?: string;
  build: OwnBuild;
}
type PairAnswer = { won: number; fights: number };

export class ArenaDrawer {
  constructor(private d: { cfg: BotConfig['ladder']; data: GameData; store: Store; seedOf: (a: string, b: string) => number; ranked: () => Ranked[] }) {}

  private lookAgain = 0;
  /** The last day that's done, so its draw isn't read again every few seconds. */
  private drawn = '';
  days = (): ArenaDraws => readDraws(JSON.parse(this.d.store.get(DAYS) || '{}'));

  /** The next fight for tomorrow's puzzles, or null. `busy`: the ladder itself still has fights to do. `ok`: whether a fight hasn't failed too often. */
  next(now: number, busy: () => boolean, ok: (key: string) => boolean): { job: LadderJob; key: string; done: (a: PairAnswer) => void } | null {
    const { cfg, store, data } = this.d;
    const at = new Date(now);
    const time = at.getUTCHours() + at.getUTCMinutes() / 60;
    const day = new Date(now + DAY_MS).toISOString().slice(0, 10);
    if (time < cfg.draw_from || time >= cfg.draw_until || day < arenaRules(data).draw.from) return null;
    if (this.drawn === day) return null;
    const days = this.days();
    if (days[day]) {
      this.drawn = day;
      return null;
    }
    let work = JSON.parse(store.get(WORK) || 'null') as Drawing | null;
    if (work?.day !== day) {
      // New builds get the chance to finish their own fights first.
      const early = time < cfg.draw_latest;
      if (early && (now < this.lookAgain || busy())) return null;
      const builds = this.d.ranked().map(({ build, ...b }) => ({ ...b, entry: build.entry }));
      const leagues = leagueList(data).filter((l) => l.id !== RANDOM);
      const from = leagues.map((l) => [l.id, { from: candidatesOf(data, l.id, builds), won: {} }] as const);
      // Too few in a class: more may come in before the latest hour.
      if (early && from.some(([, l]) => !l.from.length)) {
        this.lookAgain = now + 10 * 60_000;
        return null;
      }
      work = { day, leagues: Object.fromEntries(from.filter(([, l]) => l.from.length)) };
      store.set(WORK, JSON.stringify(work));
    }
    for (const [league, { from, won }] of Object.entries(work.leagues))
      for (let j = 1; j < from.length; j++)
        for (let i = 0; i < j; i++) {
          const [a, b, key] = [from[i]!.code, from[j]!.code, `draw|${day}|${league}|${i}|${j}`];
          if (won[`${i}|${j}`] !== undefined || !ok(key)) continue;
          const mine = work;
          return {
            key,
            job: { kind: 'pair', a, b, seed: this.d.seedOf(a, b), fightsMin: cfg.fights_min, fights: cfg.fights, league },
            done: (r) => {
              won[`${i}|${j}`] = r.won / r.fights;
              store.set(WORK, JSON.stringify(mine));
            },
          };
        }
    const today = at.toISOString().slice(0, 10);
    days[day] = Object.fromEntries(
      Object.entries(work.leagues).map(([league, { from, won }]) => {
        // A fight that can't be fought counts as even.
        const table = from.map((_, i) => from.map((_, j) => (i === j ? 0.5 : i < j ? (won[`${i}|${j}`] ?? 0.5) : 1 - (won[`${j}|${i}`] ?? 0.5))));
        return [league, drawFrom(data, arenaDailySeed(league, day), from, table, days[today]?.[league]?.[0]?.code)];
      }),
    );
    const oldest = new Date(now - KEEP_DAYS * DAY_MS).toISOString().slice(0, 10);
    store.set(DAYS, JSON.stringify(Object.fromEntries(Object.entries(days).filter(([d]) => d >= oldest))));
    store.set(WORK, '');
    return null;
  }

  /** A build that glitches with the league's account can't be in the puzzle: the draw goes on without it. */
  drop(league: string, code: string): string | null {
    const work = JSON.parse(this.d.store.get(WORK) || 'null') as Drawing | null;
    const l = work?.leagues[league];
    const out = l?.from.findIndex((c) => c.code === code) ?? -1;
    if (!work || !l || out < 0) return null;
    const { name } = l.from[out]!;
    const at = (i: number) => (i > out ? i - 1 : i);
    l.won = Object.fromEntries(Object.entries(l.won).flatMap(([k, w]) => {
      const [i, j] = k.split('|').map(Number) as [number, number];
      return i === out || j === out ? [] : [[`${at(i)}|${at(j)}`, w]];
    }));
    l.from.splice(out, 1);
    // Nobody left to play against: that day has the league's own builds.
    if (l.from.length < 2) delete work.leagues[league];
    this.d.store.set(WORK, JSON.stringify(work));
    return name;
  }

  /** For /ladder status: how many builds each league can be drawn from now. */
  counts(): { league: string; builds: number }[] {
    const { data } = this.d;
    const builds = this.d.ranked().map(({ build, ...b }) => ({ ...b, entry: build.entry }));
    const loose = { ...data, arena: { ...data.arena!, rules: { ...arenaRules(data), draw: { ...arenaRules(data).draw, least: 0, top_pct: 100 } } } };
    return leagueList(data).filter((l) => l.id !== RANDOM).map((l) => ({ league: l.name, builds: candidatesOf(loose, l.id, builds).length }));
  }
}
