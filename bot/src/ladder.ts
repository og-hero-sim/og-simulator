/**
 * The build ladder (owner, 2026-12-30): every build fights every other one, whatever its stars and gear, on the server, round the clock, and the
 * results go to the site. This keeps the list, picks what to fight next, works out the ratings and publishes them.
 *
 * - A new build first fights everyone; until then it's "waiting" and changes nobody's rating.
 * - After an update that changes fights, every matchup is fought again, oldest results shown until the new ones are in.
 * - Every result is saved at once: a restart goes on where it stopped.
 */
import type { GameData } from '../../src/engine/loader';
import { type OwnBuild, decodeOwnBuild, mythicNeeds } from '../../src/engine/arena/account';
import { encodeLeagueBuild } from '../../src/engine/arena/code';
import { fromArenaBuild } from '../../src/engine/arena/league';
import { type LadderFile, rankTable } from '../../src/engine/arena/ladder';
import { Rng } from '../../src/engine/rng';
import type { ArenaDraws } from '../../src/engine/arena/draw';
import { ArenaDrawer } from './arena-draw';
import type { BotConfig } from './config';
import type { GitHub } from './github';
import type { LadderAnswer, LadderFacts, LadderJob } from './ladder-job';
import { pack } from './mod';
import type { LadderRunner } from './ladder-runner';
import type { LadderRow, Store } from './store';
import { errorText } from './words';

const PUBLISHED = 'ladder:published';
const SPEED = 'ladder:ms-per-pair';
const ODD = 'ladder:unfit';
const OWN_LIST = 'ladder:own-list';
/** While everything is fought again after an update: for which rules, and each build's place before. */
const AGAIN = 'ladder:again';
/** Who added the builds that come with the bot. */
const OWN = 'ladder-builds.yaml';

interface LadderDeps {
  cfg: BotConfig['ladder'];
  data: GameData;
  store: Store;
  runner: LadderRunner;
  rules: { fights: string; facts: string };
  /** Null without GITHUB_TOKEN: everything is fought, nothing is published. */
  github: Pick<GitHub, 'publishFile'> | null;
  /** A message in #mod-channel. */
  tell: (text: string, ping?: string[]) => Promise<unknown>;
  problem: (where: string, e: unknown) => Promise<unknown> | void;
  now?: () => number;
}

/** The ladder as it stands: the builds that have fought everyone, best first. */
interface Standing {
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
  /** What the last published results came from. */
  private publishedFrom = '';
  /** Failed this many times since the bot started: left alone until it starts again. */
  private failed = new Map<string, number>();
  private drawer: ArenaDrawer;
  constructor(private d: LadderDeps) {
    this.drawer = new ArenaDrawer({
      cfg: d.cfg, data: d.data, store: d.store, seedOf: pairSeed,
      ranked: () => this.standing().ranked.map(({ row }) => ({ name: row.name || 'New build', ...(row.player ? { by: row.player } : {}), build: this.own(row.code)! })),
    });
  }

  /** The days' arena puzzles as the site has them: one that couldn't be published isn't played on Discord either. */
  draws = (): ArenaDraws => (JSON.parse(this.d.store.get(PUBLISHED) || '{}') as Partial<LadderFile>).days ?? {};
  /** How many builds each league's puzzle could be drawn from. */
  drawCounts = () => this.drawer.counts();

  private read = new Map<string, OwnBuild | null>();
  /** Reading a code checks the whole build, so each is read once. */
  private own(code: string) {
    if (!this.read.has(code)) this.read.set(code, decodeOwnBuild(this.d.data, code));
    return this.read.get(code);
  }

  list = () => this.d.store.ladderBuilds();

  private now = () => this.d.now?.() ?? Date.now();

  /** Builds this version of the simulator can fight with. The others keep their results and wait. */
  private rows(): { fit: LadderRow[]; odd: LadderRow[] } {
    const all = this.d.store.ladderBuilds();
    const fits = (r: LadderRow) => !!this.own(r.code);
    const checked = all.map((r) => [r, fits(r)] as const);
    return { fit: checked.filter(([, ok]) => ok).map(([r]) => r), odd: checked.filter(([, ok]) => !ok).map(([r]) => r) };
  }

  /** What to do next: names, kinds and prices, then new builds in the order they came (each against everyone before it), then results from before an update. */
  next(): { job: LadderJob; key: string; done: (a: never) => void } | null {
    const { store, cfg, rules } = this.d;
    const { fit } = this.rows();
    const ok = (key: string) => (this.failed.get(key) ?? 0) < 3;
    // Tomorrow's puzzles have a deadline, so they go first.
    const draw = this.d.github && this.drawer.next(this.now(), () => this.left(fit) > 0, ok);
    if (draw) return draw;
    const factsOf = (r: LadderRow) => ({
      job: { kind: 'facts' as const, code: r.code },
      key: `facts|${r.id}`,
      done: ({ facts }: { facts: LadderFacts }) => store.saveLadderFacts(r.id, r.name || this.freeName(r, facts.damage), JSON.stringify(facts), rules.facts),
    });
    const unnamed = fit.find((r) => !r.facts && ok(`facts|${r.id}`));
    if (unnamed) return factsOf(unnamed);
    let stale: [LadderRow, LadderRow] | null = null;
    let pick: [LadderRow, LadderRow] | null = null;
    search: for (const b of fit)
      for (const a of fit) {
        if (a.id >= b.id) break;
        const p = store.ladderPair(a.id, b.id);
        if (p && (stale || p.rules === rules.fights)) continue;
        if (!ok(pairKey(a.id, b.id))) continue;
        if (!p) {
          pick = [a, b];
          break search;
        }
        stale = [a, b];
      }
    const [a, b] = pick ?? stale ?? [];
    if (a && b) {
      return {
        job: { kind: 'pair', a: a.code, b: b.code, seed: pairSeed(a.code, b.code), fightsMin: cfg.fights_min, fights: cfg.fights },
        key: pairKey(a.id, b.id),
        done: ({ won, fights }: { won: number; fights: number }) => store.saveLadderPair({ a: a.id, b: b.id, won, fights, rules: rules.fights }),
      };
    }
    const old = fit.find((r) => r.facts_rules !== rules.facts && ok(`facts|${r.id}`));
    return old ? factsOf(old) : null;
  }

  /** Named like the leagues' builds: after what deals the most damage, with a second thing when a hero with the same stars and Mythics has one by that name. */
  private freeName(r: LadderRow, damage: readonly string[]): string {
    const same = (x: LadderRow) => this.who(x) === this.who(r);
    const taken = new Set(this.d.store.ladderBuilds().filter((x) => x.id !== r.id && x.name && same(x)).map((x) => x.name));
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
      await this.tellAgain();
      for (let todo = this.next(); todo; todo = this.next()) {
        const from = this.now();
        try {
          const answer = await runner.run(todo.job);
          if ('error' in answer) throw new Error(answer.error);
          if ('glitch' in answer) {
            await this.glitched(todo.job, answer.glitch);
            continue;
          }
          todo.done(answer as never);
          if (todo.job.kind === 'pair') {
            const was = Number(store.get(SPEED)) || this.now() - from;
            store.set(SPEED, String(Math.round(was * 0.9 + (this.now() - from) * 0.1)));
          }
        } catch (e) {
          const times = (this.failed.get(todo.key) ?? 0) + 1;
          this.failed.set(todo.key, times);
          if (!(await this.blame(todo.job, times, errorText(e)))) await problem('fighting for the build ladder', e);
        }
        await this.tellResults();
        await this.tellAgain();
      }
    } finally {
      runner.stop();
      this.working = false;
    }
  }

  /** Its fights would never end (the engine stopped one and says whose items did it): out at once. */
  private async glitched(job: LadderJob, { code, items }: { code: string | null; items: string[] }): Promise<void> {
    const codes = code ? [code] : job.kind === 'pair' ? [job.a, job.b] : [job.code];
    const why = `${items.length ? list(items.map(plain).slice(0, 4)) : 'its effects'} set each other off without end in one moment, so its fights never finish`;
    if (job.kind === 'pair' && job.league) {
      const names = codes.flatMap((c) => this.drawer.drop(job.league!, c) ?? []);
      if (names.length) await this.d.tell(`**Build ladder**: ${list(names.map(plain))} can't be in tomorrow's ${this.d.data.arena?.leagues.find((l) => l.id === job.league)?.name ?? job.league} puzzle: ${why}.`);
      return;
    }
    await this.takeOut(codes, why);
  }

  /**
   * A fight crashed or got stuck. Each of its builds is tried on its own, and the ones that can't fight go. When both can, it's tried
   * once more, and then the newer one goes: it can never fight everyone, and the ladder would wait for it for good. False: nothing
   * was taken out (the server itself may be the trouble).
   */
  private async blame(job: LadderJob, times: number, why: string): Promise<boolean> {
    if (job.kind === 'check' || (job.kind === 'pair' && job.league)) return false;
    const fights = async (code: string) => {
      const a = await this.d.runner.run({ kind: 'check', code }).catch((e: Error): LadderAnswer => ({ error: e.message }));
      return 'fine' in a;
    };
    const codes = job.kind === 'pair' ? [job.a, job.b] : [job.code];
    const bad: string[] = [];
    for (const code of codes) if (!(await fights(code))) bad.push(code);
    if (!bad.length && times < 2) return false;
    // One of the arena puzzles' own builds can't fight either: it isn't the build.
    const known = this.d.data.arena_builds[0];
    if (known && !(await fights(encodeLeagueBuild(known.league, fromArenaBuild(known))))) return false;
    const newest = this.d.store.ladderBuilds().filter((r) => codes.includes(r.code)).at(-1);
    return this.takeOut(bad.length ? bad : newest ? [newest.code] : [], `its fights don't work (${plain(why).slice(0, 200)})`);
  }

  /** Takes glitchy builds out and tells whoever added them (owner, 2026-12-31: "if builds are glitchy just stop, remove, and report to the submitting"). */
  private async takeOut(codes: readonly string[], why: string): Promise<boolean> {
    const rows = this.d.store.ladderBuilds().filter((r) => codes.includes(r.code));
    for (const r of rows) {
      const title = this.title(r);
      this.remove(r.id);
      const by = /^\d+$/.test(r.added_by) ? r.added_by : null;
      await this.d.tell(`**Build ladder**: ${by ? `<@${by}>, ` : ''}I took out **${title}**: ${why}. The other builds go on. If a later update fixes it, this puts it back:\n\`\`\`\n/ladder add codes:${r.code}\n\`\`\``, by ? [by] : []);
    }
    return rows.length > 0;
  }

  /**
   * After an update that changes fights, a message when everything is fought again and one when that's done, with the new top (the
   * owner, 2027-01-01: "I need a text at the top of the ladder saying that its calculating, also tell me in discord"). Each is said
   * once, also when the bot starts again in between.
   */
  private async tellAgain(): Promise<void> {
    const { store, rules } = this.d;
    const was = JSON.parse(store.get(AGAIN) || 'null') as { rules: string; places: Record<string, number> } | null;
    if (was?.rules === rules.fights) {
      if (this.left()) return;
      const { ranked } = this.standing();
      store.set(AGAIN, '');
      // The site stops saying it's calculating at the same time.
      await this.publish();
      const moved = (id: number, place: number) => (!was.places[id] ? 'new' : was.places[id] === place ? 'same place' : `was ${was.places[id]}`);
      const top = ranked.slice(0, 10).map(({ row, rating }, i) => `${i + 1}. **${this.title(row)}**, Elo ${rating} (${moved(row.id, i + 1)})`);
      for (const text of pack([`**Build ladder**: done calculating, all ${ranked.length} builds have fought again. The top ${top.length} now:`, ...top])) await this.d.tell(text);
      return;
    }
    const again = this.again();
    if (!again) {
      // An update that was taken back: the old results count again.
      if (was) store.set(AGAIN, '');
      return;
    }
    // Another update in the middle of it: the places to compare with are still the ones from before the first.
    const places = was?.places ?? Object.fromEntries(this.standing().ranked.map(({ row }, i) => [row.id, i + 1]));
    store.set(AGAIN, JSON.stringify({ rules: rules.fights, places }));
    const min = this.minutesLeft();
    await this.d.tell(`**Build ladder**: calculating again, because ${was ? 'another' : 'an'} update changed the fights. ${again} matchup${again === 1 ? '' : 's'} to fight${min ? `, ${timeText(min)}` : ''}. The site says so at the top of the ladder, and the ranking there can still change. I'll post the new top here when it's done.`);
  }

  standing(): Standing {
    const { store } = this.d;
    const { fit } = this.rows();
    const ranked: LadderRow[] = [];
    const waiting: LadderRow[] = [];
    // In the order they were added: whoever has fought everyone in before them is in.
    for (const r of fit) (ranked.every((o) => store.ladderPair(o.id, r.id)) ? ranked : waiting).push(r);
    const share = (a: LadderRow, b: LadderRow) => {
      if (a === b) return 0.5;
      const p = store.ladderPair(a.id, b.id)!;
      return (p.a === a.id ? p.won : p.fights - p.won) / p.fights;
    };
    const table = ranked.map((a) => ranked.map((b) => share(a, b)));
    const { order, ratings } = rankTable(table);
    return { ranked: order.map((i) => ({ row: ranked[i]!, rating: ratings[i]!, wins: order.map((j) => Math.round(1000 * table[i]![j]!) / 10) })), waiting, left: this.left(fit) };
  }

  /** Matchups without a result by today's rules. */
  private left(fit = this.rows().fit): number {
    return fit.reduce((n, b, i) => n + fit.slice(0, i).filter((a) => this.d.store.ladderPair(a.id, b.id)?.rules !== this.d.rules.fights).length, 0);
  }

  /** Matchups with a result from before an update, still to be fought again. */
  private again(fit = this.rows().fit): number {
    return fit.reduce((n, b, i) => n + fit.slice(0, i).filter((a) => (this.d.store.ladderPair(a.id, b.id)?.rules ?? this.d.rules.fights) !== this.d.rules.fights).length, 0);
  }

  /** What the site gets, without the time. Nothing about who added a build. */
  private results(): Omit<LadderFile, 'updated'> {
    const { ranked, waiting, left } = this.standing();
    const days = this.drawer.days();
    const again = this.again();
    const minutes = left ? this.minutesLeft() : null;
    return {
      v: 2,
      fights: this.d.cfg.fights,
      waiting: waiting.length,
      left,
      ...(again ? { again } : {}),
      ...(minutes ? { minutes } : {}),
      ...(Object.keys(days).length ? { days } : {}),
      builds: ranked.map(({ row, rating, wins }) => {
        const f = row.facts ? (JSON.parse(row.facts) as LadderFacts) : null;
        return { code: row.code, name: row.name || 'New build', ...(row.player ? { by: row.player } : {}), rating, wins, ...(f ? { cost: f.cost, max: f.max, achievable: f.achievable, kinds: f.kinds } : {}) };
      }),
    };
  }

  /** Puts new results on the site's branch. Called every few minutes. */
  async publish(): Promise<void> {
    const { github, store, cfg, problem } = this.d;
    if (!github || this.publishing) return;
    // Working out every rating takes a while, so not when nothing happened since the last time.
    const from = `${store.ladderVersion}|${JSON.stringify(this.drawer.days())}`;
    if (from === this.publishedFrom) return;
    const now = JSON.stringify(this.results());
    if (now === (store.get(PUBLISHED) ?? '') || (!store.get(PUBLISHED) && !store.ladderBuilds().length)) return void (this.publishedFrom = from);
    this.publishing = true;
    try {
      const file: LadderFile = { ...(JSON.parse(now) as Omit<LadderFile, 'updated'>), updated: new Date(this.now()).toISOString() };
      await github.publishFile(cfg.branch, cfg.path, JSON.stringify(file), 'Build ladder results', cfg.author);
      store.set(PUBLISHED, now);
      this.publishedFrom = from;
    } catch (e) {
      await problem('publishing the build ladder', e);
    } finally {
      this.publishing = false;
    }
  }

  /** Once the new builds have all fought, one message about them. */
  private async tellResults(): Promise<void> {
    // Checked after every matchup, so without working out the ratings first.
    const rows = this.d.store.ladderBuilds().filter((r) => this.own(r.code));
    if (rows.length < 2 || rows.every((r) => r.told)) return;
    if (!rows.every((b, i) => b.told || rows.every((a, j) => i === j || this.d.store.ladderPair(a.id, b.id)))) return;
    const { ranked } = this.standing();
    const fresh = ranked.flatMap((x, i) => (x.row.told ? [] : [{ x, place: i + 1 }]));
    if (!fresh.length) return;
    this.d.store.ladderTold(fresh.map(({ x }) => x.row.id));
    const lines = fresh.map(({ x, place }) => {
      // Many at once: only how they did.
      if (fresh.length > 5) return `- Number ${place} of ${ranked.length}: ${this.title(x.row)}, Elo ${x.rating}`;
      const foes = ranked.map((o, i) => ({ o, w: x.wins[i]! })).filter(({ o }) => o !== x);
      const worst = foes.reduce((a, b) => (b.w < a.w ? b : a));
      return `- **${this.title(x.row)}**: number ${place} of ${ranked.length}, Elo ${x.rating}. Wins more than half against ${foes.filter(({ w }) => w > 50).length} of ${foes.length}; worst against ${this.title(worst.o.row)} (${Math.round(worst.w)}%).`;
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

  /** "Rose 8★, 6 Mythic +4": the hero and how strong its account is. */
  private who(r: LadderRow): string {
    const b = this.own(r.code);
    if (!b) return '';
    const mythics = Object.values(mythicNeeds(b)).reduce((x, y) => x + y, 0);
    const w = b.entry.gear.weapon ? b.account.gear[0]! : null;
    return `${this.d.data.heroes.get(b.entry.hero)!.name} ${b.account.hero}★, ${mythics ? `${mythics} Mythic` : 'no Mythic'}${w?.tier ? `, weapon +${w.tier}` : ''}`;
  }

  title(r: LadderRow): string {
    const [hero, ...rest] = this.who(r).split(', ');
    return plain(`${hero ? `${hero}: ` : ''}${r.name || 'new build'}${rest.length ? ` (${rest.join(', ')})` : ''}${r.player ? `, by ${r.player}` : ''}`);
  }

  /** Adds builds that were read already; returns which were new. */
  add(builds: readonly { league: string; code: string; name?: string; player?: string | null }[], who: string): { added: LadderRow[]; there: LadderRow[]; full: number } {
    const added: number[] = [];
    const there: string[] = [];
    let full = 0;
    for (const b of builds) {
      if (this.d.store.ladderBuilds().some((r) => r.code === b.code)) there.push(b.code);
      else if (this.d.store.ladderBuilds().length >= this.d.cfg.max_builds) full++;
      else {
        const id = this.d.store.addLadderBuild({ league: b.league, code: b.code, name: b.name ?? '', player: b.player ?? null, added_by: who }, this.now());
        if (id) added.push(id);
      }
    }
    const rows = this.d.store.ladderBuilds();
    return { added: rows.filter((r) => added.includes(r.id)), there: rows.filter((r) => there.includes(r.code)), full };
  }

  /** Builds that come with the bot (ladder-builds.yaml), each only once ever: one that was taken out stays out. One whose code isn't in the file any more (`file`: all of them, also ones that don't fit today) goes. */
  async addOwn(builds: readonly { league: string; code: string; name: string }[], file: readonly string[] = builds.map((b) => b.code)): Promise<void> {
    const gone = file.length ? this.d.store.ladderBuilds().filter((r) => r.added_by === OWN && !file.includes(r.code)) : [];
    const out = gone.map((r) => `- ${this.title(r)}`);
    for (const r of gone) this.remove(r.id);
    const had = (this.d.store.get(OWN_LIST) ?? '').split(' ').filter(Boolean);
    const { added, there } = this.add(builds.filter((b) => !had.includes(b.code)), OWN);
    const seen = [...added, ...there].map((r) => r.code);
    if (seen.length) this.d.store.set(OWN_LIST, [...had, ...seen].join(' '));
    const news = [...(added.length ? ['**Build ladder**: this update brings new builds.', ...added.map((r) => `- ${this.title(r)}`)] : []), ...(out.length ? ['**Build ladder**: this update takes these out, or has a newer version of them.', ...out] : [])];
    for (const text of news.length ? pack(news) : []) await this.d.tell(text);
  }

  /** Gives a build another name; without one, the name it would have got by itself: after what deals its damage (the owner, 2027-01-02, asked whether admins may rename builds: "Yes allow that"). Null: there's no such build. */
  rename(id: number, name: string): LadderRow | null {
    const { store } = this.d;
    const r = store.ladderBuilds().find((x) => x.id === id);
    if (!r) return null;
    store.renameLadderBuild(id, name || (r.facts ? this.freeName(r, (JSON.parse(r.facts) as LadderFacts).damage) : ''));
    return store.ladderBuilds().find((x) => x.id === id)!;
  }

  remove(id: number): LadderRow | null {
    const r = this.d.store.ladderBuilds().find((x) => x.id === id);
    if (r) this.d.store.removeLadderBuild(id);
    return r ?? null;
  }

  /** Minutes until everything is fought, or null before the first fight. */
  minutesLeft(): number | null {
    const ms = Number(this.d.store.get(SPEED));
    return ms ? Math.ceil((ms * this.left()) / 60_000) : null;
  }
}

/** "about 40 minutes". */
export const timeText = (min: number) => (min < 90 ? `about ${min} minute${min === 1 ? '' : 's'}` : `about ${Math.round(min / 60)} hours`);

const list = (x: readonly string[]) => (x.length > 1 ? `${x.slice(0, -1).join(', ')} and ${x.at(-1)}` : (x[0] ?? ''));

/** A player's or build's name can't format a Discord message or ping anyone. */
export const plain = (t: string) => t.replace(/[\\`*_[\]<>@#|~]/g, '');
