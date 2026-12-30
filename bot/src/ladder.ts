/**
 * The build ladder (owner, 2026-12-30): every build of a league fights every other one on the server, round the clock, and the
 * results go to the site. This keeps the list, picks what to fight next, works out the ratings and publishes them.
 *
 * - A new build first fights everyone; until then it's "waiting" and changes nobody's rating.
 * - After an update that changes fights, every matchup is fought again, oldest results shown until the new ones are in.
 * - Every result is saved at once: a restart goes on where it stopped.
 */
import type { GameData } from '../../src/engine/loader';
import { decodeLeagueBuild } from '../../src/engine/arena/code';
import { type LadderFile, type LadderLeague, rankTable } from '../../src/engine/arena/ladder';
import { leagueList } from '../../src/engine/arena/league';
import { Rng } from '../../src/engine/rng';
import type { BotConfig } from './config';
import type { GitHub } from './github';
import type { LadderFacts, LadderJob } from './ladder-job';
import { pack } from './mod';
import type { LadderRunner } from './ladder-runner';
import type { LadderPair, LadderRow, Store } from './store';

const PUBLISHED = 'ladder:published';
const SPEED = 'ladder:ms-per-pair';
const ODD = 'ladder:unfit';

export interface LadderDeps {
  cfg: BotConfig['ladder'];
  data: GameData;
  store: Store;
  runner: LadderRunner;
  rules: { fights: string; prices: string };
  /** Null without GITHUB_TOKEN: everything is fought, nothing is published. */
  github: Pick<GitHub, 'publishFile'> | null;
  /** A message in #mod-channel. */
  tell: (text: string) => Promise<unknown>;
  problem: (where: string, e: unknown) => Promise<unknown> | void;
  now?: () => number;
}

/** A league as it stands: the builds that have fought everyone, best first. */
export interface Standing {
  league: string;
  name: string;
  ranked: { row: LadderRow; rating: number | null; wins: number[] }[];
  waiting: LadderRow[];
  left: number;
}

const pairKey = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);
/** Every matchup has its own fights, the same ones whenever it's fought again. */
export const pairSeed = (a: string, b: string) => Math.floor(new Rng(`ladder|${a}|${b}`).next() * 2 ** 30);

export class Ladder {
  private working = false;
  private publishing = false;
  /** Failed this many times since the bot started: left alone until it starts again. */
  private failed = new Map<string, number>();
  constructor(private d: LadderDeps) {}

  private read = new Map<string, ReturnType<typeof decodeLeagueBuild>>();
  /** Reading a code checks the whole build, so each is read once. */
  private entry(code: string) {
    if (!this.read.has(code)) this.read.set(code, decodeLeagueBuild(this.d.data, code));
    return this.read.get(code)?.entry;
  }

  list = () => this.d.store.ladderBuilds();

  private now = () => this.d.now?.() ?? Date.now();

  /** Builds this version of the simulator can fight with. The others keep their results and wait. */
  private rows(): { fit: LadderRow[]; odd: LadderRow[] } {
    const all = this.d.store.ladderBuilds();
    const fits = (r: LadderRow) => !!this.entry(r.code);
    const checked = all.map((r) => [r, fits(r)] as const);
    return { fit: checked.filter(([, ok]) => ok).map(([r]) => r), odd: checked.filter(([, ok]) => !ok).map(([r]) => r) };
  }

  private pairs(): Map<string, LadderPair> {
    return new Map(this.d.store.ladderPairs().map((p) => [pairKey(p.a, p.b), p]));
  }

  /** What to do next: names and prices, then new builds in the order they came (each against everyone before it), then results from before an update. */
  next(): { job: LadderJob; key: string; done: (a: never) => void } | null {
    const { store, cfg, rules } = this.d;
    const { fit } = this.rows();
    const ok = (key: string) => (this.failed.get(key) ?? 0) < 3;
    const factsOf = (r: LadderRow) => ({
      job: { kind: 'facts' as const, code: r.code },
      key: `facts|${r.id}`,
      done: ({ facts }: { facts: LadderFacts }) => store.saveLadderFacts(r.id, r.name || this.freeName(r, facts.damage), JSON.stringify(facts), rules.prices),
    });
    const unnamed = fit.find((r) => !r.facts && ok(`facts|${r.id}`));
    if (unnamed) return factsOf(unnamed);
    const pairs = this.pairs();
    let stale: [LadderRow, LadderRow] | null = null;
    let pick: [LadderRow, LadderRow] | null = null;
    search: for (const b of fit)
      for (const a of fit) {
        if (a.id >= b.id) break;
        const key = pairKey(a.id, b.id);
        if (a.league !== b.league || !ok(key)) continue;
        const p = pairs.get(key);
        if (!p) {
          pick = [a, b];
          break search;
        }
        if (!stale && p.rules !== rules.fights) stale = [a, b];
      }
    const [a, b] = pick ?? stale ?? [];
    if (a && b) {
      return {
        job: { kind: 'pair', a: a.code, b: b.code, seed: pairSeed(a.code, b.code), fightsMin: cfg.fights_min, fights: cfg.fights },
        key: pairKey(a.id, b.id),
        done: ({ won, fights }: { won: number; fights: number }) => store.saveLadderPair({ a: a.id, b: b.id, won, fights, rules: rules.fights }),
      };
    }
    const old = fit.find((r) => r.facts_rules !== rules.prices && ok(`facts|${r.id}`));
    return old ? factsOf(old) : null;
  }

  /** Named like the leagues' builds: after what deals the most damage, with a second thing when the hero has one by that name. */
  private freeName(r: LadderRow, damage: readonly string[]): string {
    const hero = (x: LadderRow) => this.entry(x.code)?.hero;
    const taken = new Set(this.d.store.ladderBuilds().filter((x) => x.id !== r.id && x.league === r.league && x.name && hero(x) === hero(r)).map((x) => x.name));
    const names = damage.map((_, i) => damage.slice(0, i + 1).join(' + '));
    const base = names[0] ?? 'No damage';
    let n = 2;
    while (taken.has(`${base} ${n}`)) n++;
    return names.find((x) => !taken.has(x)) ?? (taken.has(base) ? `${base} ${n}` : base);
  }

  /** Works until nothing is left. Called every few seconds; only one at a time. */
  async work(): Promise<void> {
    if (this.working) return;
    this.working = true;
    const { runner, problem, store } = this.d;
    try {
      for (let todo = this.next(); todo; todo = this.next()) {
        const from = this.now();
        try {
          const answer = await runner.run(todo.job);
          if ('error' in answer) throw new Error(answer.error);
          todo.done(answer as never);
          if (todo.job.kind === 'pair') {
            const was = Number(store.get(SPEED)) || this.now() - from;
            store.set(SPEED, String(Math.round(was * 0.9 + (this.now() - from) * 0.1)));
          }
        } catch (e) {
          this.failed.set(todo.key, (this.failed.get(todo.key) ?? 0) + 1);
          await problem('fighting for the build ladder', e);
        }
        await this.tellResults();
      }
    } finally {
      runner.stop();
      this.working = false;
    }
  }

  /** Every league with builds, in the leagues' order. */
  standings(): Standing[] {
    const { fit } = this.rows();
    const pairs = this.pairs();
    return leagueList(this.d.data).flatMap(({ id, name }): Standing[] => {
      const mine = fit.filter((r) => r.league === id);
      if (!mine.length) return [];
      const ranked: LadderRow[] = [];
      const waiting: LadderRow[] = [];
      // In the order they were added: whoever has fought everyone in before them is in.
      for (const r of mine) (ranked.every((o) => pairs.has(pairKey(o.id, r.id))) ? ranked : waiting).push(r);
      const share = (a: LadderRow, b: LadderRow) => {
        if (a === b) return 0.5;
        const p = pairs.get(pairKey(a.id, b.id))!;
        return (p.a === a.id ? p.won : p.fights - p.won) / p.fights;
      };
      const table = ranked.map((a) => ranked.map((b) => share(a, b)));
      const { order, ratings } = rankTable(table);
      const left = mine.reduce((n, b, i) => n + mine.slice(0, i).filter((a) => pairs.get(pairKey(a.id, b.id))?.rules !== this.d.rules.fights).length, 0);
      return [{ league: id, name, ranked: order.map((i) => ({ row: ranked[i]!, rating: ratings[i]!, wins: order.map((j) => Math.round(1000 * table[i]![j]!) / 10) })), waiting, left }];
    });
  }

  /** What the site gets, without the time. Nothing about who added a build. */
  private results(): Omit<LadderFile, 'updated'> {
    return {
      v: 1,
      fights: this.d.cfg.fights,
      leagues: this.standings().map(({ league, ranked, waiting, left }): LadderLeague => ({
        league,
        waiting: waiting.length,
        left,
        builds: ranked.map(({ row, rating, wins }) => {
          const f = row.facts ? (JSON.parse(row.facts) as LadderFacts) : null;
          return { code: row.code, name: row.name || 'New build', ...(row.player ? { by: row.player } : {}), rating, wins, ...(f ? { cost: f.cost, max: f.max, achievable: f.achievable } : {}) };
        }),
      })),
    };
  }

  /** Puts new results on the site's branch. Called every few minutes. */
  async publish(): Promise<void> {
    const { github, store, cfg, problem } = this.d;
    if (!github || this.publishing) return;
    const now = JSON.stringify(this.results());
    if (now === (store.get(PUBLISHED) ?? '') || (!store.get(PUBLISHED) && !store.ladderBuilds().length)) return;
    this.publishing = true;
    try {
      const file: LadderFile = { ...(JSON.parse(now) as Omit<LadderFile, 'updated'>), updated: new Date(this.now()).toISOString() };
      await github.publishFile(cfg.branch, cfg.path, JSON.stringify(file), 'Build ladder results', cfg.author);
      store.set(PUBLISHED, now);
    } catch (e) {
      await problem('publishing the build ladder', e);
    } finally {
      this.publishing = false;
    }
  }

  /** Once the new builds have all fought, one message about them. */
  private async tellResults(): Promise<void> {
    // Checked after every matchup, so without working out the ratings first.
    const rows = this.d.store.ladderBuilds();
    const untold = rows.filter((r) => !r.told && this.entry(r.code));
    if (!untold.length) return;
    const pairs = this.pairs();
    const done = (league: string) => {
      const mine = rows.filter((r) => r.league === league && this.entry(r.code));
      return mine.every((b, i) => mine.slice(0, i).every((a) => pairs.has(pairKey(a.id, b.id))));
    };
    if (![...new Set(untold.map((r) => r.league))].some(done)) return;
    const all = this.standings();
    const fresh = all.flatMap((s) => (s.ranked.length < 2 || s.waiting.some((r) => !r.told) ? [] : s.ranked.flatMap((x, i) => (x.row.told ? [] : [{ s, x, place: i + 1 }]))));
    if (!fresh.length) return;
    this.d.store.ladderTold(fresh.map(({ x }) => x.row.id));
    const lines = fresh.map(({ s, x, place }) => {
      // Many at once: only how they did.
      if (fresh.length > 5) return `- ${s.name}, number ${place} of ${s.ranked.length}: ${this.title(x.row)}, rating ${x.rating}`;
      const foes = s.ranked.map((o, i) => ({ o, w: x.wins[i]! })).filter(({ o }) => o !== x);
      const worst = foes.reduce((a, b) => (b.w < a.w ? b : a));
      return `- **${this.title(x.row)}**: number ${place} of ${s.ranked.length} in ${s.name}, rating ${x.rating}. Wins more than half against ${foes.filter(({ w }) => w > 50).length} of ${foes.length}; worst against ${this.title(worst.o.row)} (${Math.round(worst.w)}%).`;
    });
    for (const text of pack(['**Build ladder**: the new builds have fought everyone.', ...lines])) await this.d.tell(text);
  }

  /** At the start: which builds an update made impossible. Said once. */
  async check(): Promise<void> {
    const { odd } = this.rows();
    const ids = odd.map((r) => r.id).join();
    if (ids === (this.d.store.get(ODD) ?? '')) return;
    this.d.store.set(ODD, ids);
    if (odd.length) await this.d.tell(`**Build ladder**: ${odd.length === 1 ? 'this build does' : 'these builds do'} not fit the current rules any more, so ${odd.length === 1 ? "it's" : "they're"} off the site: ${odd.map((r) => this.title(r)).join(', ')}. Take ${odd.length === 1 ? 'it' : 'them'} out with \`/ladder remove\`, or leave ${odd.length === 1 ? 'it' : 'them'} for when it changes back.`.slice(0, 1990));
  }

  title(r: LadderRow): string {
    const hero = this.entry(r.code)?.hero;
    return plain(`${hero ? `${this.d.data.heroes.get(hero)!.name}: ` : ''}${r.name || 'new build'}${r.player ? `, by ${r.player}` : ''}`);
  }

  /** Adds builds that were read already; returns which were new. */
  add(builds: readonly { league: string; code: string; name?: string; player?: string | null }[], who: string): { added: LadderRow[]; there: LadderRow[]; full: number } {
    const added: number[] = [];
    const there: string[] = [];
    let full = 0;
    const count = new Map<string, number>();
    for (const r of this.d.store.ladderBuilds()) count.set(r.league, (count.get(r.league) ?? 0) + 1);
    for (const b of builds) {
      if (this.d.store.ladderBuilds().some((r) => r.code === b.code)) there.push(b.code);
      else if ((count.get(b.league) ?? 0) >= this.d.cfg.max_builds) full++;
      else {
        const id = this.d.store.addLadderBuild({ league: b.league, code: b.code, name: b.name ?? '', player: b.player ?? null, added_by: who }, this.now());
        if (id) added.push(id);
        count.set(b.league, (count.get(b.league) ?? 0) + 1);
      }
    }
    const rows = this.d.store.ladderBuilds();
    return { added: rows.filter((r) => added.includes(r.id)), there: rows.filter((r) => there.includes(r.code)), full };
  }

  remove(id: number): LadderRow | null {
    const r = this.d.store.ladderBuilds().find((x) => x.id === id);
    if (r) this.d.store.removeLadderBuild(id);
    return r ?? null;
  }

  /** Minutes until everything is fought, or null before the first fight. */
  minutesLeft(): number | null {
    const ms = Number(this.d.store.get(SPEED));
    const left = this.standings().reduce((n, s) => n + s.left, 0);
    return ms ? Math.ceil((ms * left) / 60_000) : null;
  }

}

/** A player's or build's name can't format a Discord message or ping anyone. */
export const plain = (t: string) => t.replace(/[\\`*_[\]<>@#|~]/g, '');
