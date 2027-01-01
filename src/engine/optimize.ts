/**
 * Build optimizer: a local search over my layout, scored by battles against a list of opponent builds.
 *
 * Every candidate plays the same seeds against every opponent (common random numbers), so two
 * candidates are compared on the same luck. A match scores my HP % left minus the opponent's HP %
 * left, plus `shieldWeight` for each unused once-per-battle save (Celestial Shield) I still have and
 * minus it for each one the opponent still has.
 *
 * The search isn't blind: each scored build gets a diagnosis from its battles (where my damage comes
 * from, what hurts me most in my worst matchup, which items do little). Targeted changes use it:
 * replace a weak item with one that counters that weakness, or with one that pushes my main damage
 * source further, and place the new item where its dots link up with the most items. Moves, swaps,
 * rotations and "re-place one item at its best spot" refine the layout in between. A change is kept
 * when the mean score doesn't drop by more than the current temperature (simulated annealing).
 *
 * What counts depends on the mode (OptimizeOptions.goal; user, 2026-12-24: each mode needs its own Optimize): beating the
 * opponents (above), or the damage dealt, scored as % more than the starting build (raids, the target dummy).
 *
 * Where things go comes from the placement table (data/placement_table.yaml, src/engine/placement): what each dot connection
 * is worth, learned from fights. That's an average over all kinds of bags, so the search first corrects it for this one by trying
 * out many arrangements with a few fights each (src/engine/placement/tryouts.ts). Then it starts by comparing thousands of layouts of the same items by that table and
 * fighting with the best few, and later changes use it to find a new item's spot. Without a table, every link counts the same.
 *
 * `optimize` is a generator that yields after every battle, so the UI can run it in time slices. Before each build's
 * battles it yields a BattleRequest; a driver with workers answers it with the results (see OptimizeProgress.request).
 */
import { runBattle } from './combat/battle';
import type { EnemyInput } from './combat/enemy';
import type { GameData, Skin } from './loader';
import { type Loadout, buildLoadout, buildValue, skinWearers } from './loadout';
import type { LayoutData, PlacementWorth, Profile } from './model';
import { parseAbbrev } from './numbers';
import { type Fits, type Placement, fixIdle, idleItems, shopItemsFor, totalLinks, tryLayout } from './optimizer/arrange';
import { type Move, neighbour } from './optimizer/moves';
import {
  type Breakdown, type Diagnosis, type MatchScore, type OpponentSummary, type ScoredBattle, addToBreakdown, balanced, damageScore, diagnose, matchScore,
  mean, scoredBattle, summarize, wmean,
} from './optimizer/score';
import { countConnections, searchByTable } from './placement/table';
import { type Tryout, SHAKE, TRYOUT, correct } from './placement/tryouts';
import { Rng } from './rng';
import { checkSkinQuest } from './skinQuests';

export interface Opponent {
  name: string;
  /** One entry per fight (as resolveEnemies returns it). */
  enemy: EnemyInput[];
  /** How much beating this one counts (default 1): a weighted mean over the opponents (user, 2026-10-20). */
  weight?: number;
}

export interface OptimizeOptions {
  /** Battles per opponent for each candidate (seeds seedBase … seedBase + n − 1). */
  seeds: number;
  /** Candidates to try after the starting build. */
  iterations: number;
  /** Score points for each unused once-per-battle save (Celestial Shield). */
  shieldWeight: number;
  /** Also replace shop items with other shop items, and add items into empty cells, within `valueBudget`. */
  allowItemChanges: boolean;
  valueBudget?: number;
  /** A rule for all shop items together (their ids): only changes that keep it are tried. */
  itemsAllowed?: (items: string[]) => boolean;
  /** Starting temperature in score points (0 = only accept changes that don't lower the score). */
  temperature: number;
  seedBase: number;
  /** Seed for the search's own choices. */
  searchSeed: number | string;
  mode?: string;
  /** What a better build is: it beats the opponents (default), or it deals more damage. */
  goal?: 'win' | 'damage';
  /** With goal 'damage': the damage that scores 0. Default: the starting build's; runs that share a list share it. */
  damageRef?: number;
  /** false: only gear and starting equipment may be in the bag (raids), so no shop item is ever added. */
  shopItems?: boolean;
  /** false: no starting equipment is brought or swapped (arena puzzles, where everything has to be bought). */
  startingEquipment?: boolean;
  durationS?: number;
  /** Skip builds that break the quest of an equipped skin the starting build meets (Dream Eater's Creature value …). */
  keepSkinQuests?: boolean;
  /**
   * Balance matchups (default on): the search maximises the mean over opponents of a score with diminishing
   * returns above 0, so winning a won matchup by more counts less than helping a lost one.
   */
  balance?: boolean;
  /** Use the placement table (default on, when the data has one). */
  table?: boolean;
  /** Correct the table for this very bag first, by trying out many arrangements of it with a few fights each (default on). */
  tryouts?: boolean;
  /** Move or drop items that do nothing after the search (default on). */
  cleanup?: boolean;
  /** Several search seeds in one list (optimizeMany): scored builds go into this shared list (ids stay unique). */
  sink?: Candidate[];
  /** The starting build's parent (a chained run starts from the previous run's best). */
  startParent?: number;
  /** Which search-seed run a build came from (1, 2 …). */
  runLabel?: number | string;
  /**
   * Shake up when stuck: after `patience` builds without a better best, make `size` changes in a row from the
   * best build and keep the result even if it scores worse, then search on from there. Each time it's stuck
   * again the shake-up grows by one change (back to `size` when the best improves).
   */
  shakeUp?: { patience: number; size: number };
}

export interface Candidate {
  id: number;
  /** The candidate it was made from (null for the starting build). */
  parent: number | null;
  change: string;
  /** Why this change was tried. */
  reason: string;
  placements: Placement[];
  value: number;
  opponents: OpponentSummary[];
  /** Mean over opponents (each opponent counts the same). */
  meanScore: number;
  /** What the search maximises: with balance on, the mean of balanced(matchup score); otherwise meanScore. */
  objective: number;
  winRate: number;
  diagnosis: Diagnosis;
  /** Dot links in the layout (effects reaching other items); ties go to the better-linked build. */
  links: number;
  /** Kept as the new current build. */
  accepted: boolean;
  /** With several search seeds: which run (1, 2 …) it came from. */
  run?: number | string;
}

/**
 * The battles one build needs (each opponent × each seed), offered to the driver before they run: a driver that
 * can run them elsewhere (workers) sends back the results, in this order, as the generator's next value.
 */
export interface BattleRequest {
  profile: Profile;
  layout: LayoutData;
  jobs: { opponent: number; seed: number }[];
}

/** Runs one request's battles here (what a worker does with it). */
export function runRequest(data: GameData, request: BattleRequest, opponents: readonly Pick<Opponent, 'enemy'>[], opts: Pick<OptimizeOptions, 'mode' | 'durationS'>, from = 0, to = request.jobs.length): ScoredBattle[] {
  const lo = buildLoadout(data, request.profile, request.layout);
  return request.jobs.slice(from, to).map((j) => {
    const enemy = opponents[j.opponent]!.enemy;
    return scoredBattle(runBattle(lo, enemy, { mode: opts.mode, durationS: opts.durationS, seed: j.seed, trace: false }), enemy.length);
  });
}

export interface OptimizeProgress {
  /** Present once per build, before its battles: see BattleRequest. */
  request?: BattleRequest;
  candidate: number;
  battles: number;
  totalBattles: number;
  best: Candidate | null;
  current: Candidate | null;
  latest: Candidate | null;
  /** Every build scored so far, in order (lets a stopped run show what it found). */
  candidates: readonly Candidate[];
  warnings: string[];
}

export interface OptimizeResult {
  candidates: Candidate[];
  start: Candidate;
  best: Candidate;
  /** Things to know about skin quests (can't be checked in one battle, not met, guarded). */
  warnings: string[];
  /** With goal 'damage': the damage that scores 0 (the starting build's). */
  damageRef?: number;
}

/**
 * Skin quests for an optimizer run: the equipped skins whose quest the starting build meets are guarded
 * (when `keep`), and notes say what one battle can't tell or what isn't met.
 */
export function skinQuestGuard(data: GameData, profile: Profile, startLo: Loadout, keep: boolean): { warnings: string[]; guarded: Skin[] } {
  const warnings: string[] = [];
  const guarded: Skin[] = [];
  for (const id of profile.equipped_skins ?? []) {
    const skin = data.skins.get(id);
    if (!skin?.skill || !profile.skins?.some((s) => s.id === id) || !startLo.hero || !skinWearers(startLo, profile.equipped_skins ?? []).get(id)) continue;
    // Forced on: its quest isn't guarded or mentioned (the skill stays on whatever the search changes).
    if ((profile.skin_quests_forced ?? []).includes(id)) continue;
    const q = checkSkinQuest(startLo, skin);
    const name = `${skin.skill.name} (${skin.name})`;
    if (q.status === 'run') {
      const done = (profile.skin_quests_done ?? []).includes(id);
      warnings.push(`${name}: its quest (${q.detail}) can't be checked in one battle, so no change can lose it here. It counts as ${done ? 'done' : 'not done'}, from the layout's "quest done" tick.`);
    } else if (q.status === 'not_met') {
      warnings.push(`${name}: the starting build doesn't meet its quest (${q.detail}), so the skill is off until a change meets it.`);
    } else if (q.status === 'met') {
      if (keep) {
        guarded.push(skin);
        warnings.push(`${name}: builds that would break its quest (${q.detail} now) are skipped.`);
      } else warnings.push(`${name}: changes may break its quest (${q.detail} now); a build that does loses the skill in its battles.`);
    }
  }
  return { warnings, guarded };
}

/**
 * An opponent build with my base stats × `multiple` (HP, ATK and Block; Stat Details as mine); its hero,
 * gear, pets, skins and bag stay its own. multiple 2 = an enemy twice as strong as me on paper.
 */
export function withMyBaseStats<B extends { profile: Profile }>(build: B, mine: Profile, multiple = 1): B {
  const m = (v: string | number) => (multiple === 1 ? v : parseAbbrev(v) * multiple);
  const s = mine.basic_stats;
  return {
    ...build,
    profile: { ...build.profile, basic_stats: { hp: m(s.hp), atk: m(s.atk), initial_block: m(s.initial_block) }, detailed_stats: { ...mine.detailed_stats } },
  };
}

/** Layouts from the placement table that the search fights with before anything else. */
const TABLE_BUILDS = 8;
/** Rounds of them, when the bag was tried out first. */
const TABLE_ROUNDS = 3;
/** The most of a search's fights that go to trying out the bag. */
const TRYOUT_SHARE = 0.1;

/** The best layouts of these items by the placement table that are allowed here (skin quests kept). */
function tableLayouts(data: GameData, profile: Profile, base: LayoutData, placements: Placement[], worth: PlacementWorth, rng: Rng, fits: Fits, keep: number): { placements: Placement[]; lo: Loadout }[] {
  if (keep < 1) return [];
  const now = shapeOf(placements);
  return searchByTable(worth, buildLoadout(data, profile, { ...base, placements }), placements, rng, { keep })
    .filter((x) => shapeOf(x.placements) !== now)
    .flatMap((x) => {
      const lo = fits(x.placements);
      return lo ? [{ placements: x.placements, lo }] : [];
    });
}

/** Where everything is, to tell two layouts of the same items apart. */
const shapeOf = (ps: readonly Placement[]) => ps.map((p) => `${p.id}:${p.x},${p.y},${p.rotation}`).join(' ');

/** Run the search; yields after every battle. */
export function* optimize(
  data: GameData,
  profile: Profile,
  base: LayoutData,
  opponents: Opponent[],
  opts: OptimizeOptions,
): Generator<OptimizeProgress, OptimizeResult, ScoredBattle[] | undefined> {
  if (opponents.length === 0) throw new Error('Pick at least one opponent build.');
  const rng = new Rng(opts.searchSeed);
  let total = (opts.iterations + 1) * opponents.length * opts.seeds;
  let battles = 0;
  const candidates: Candidate[] = opts.sink ?? [];
  let current: Candidate | null = null;
  let best: Candidate | null = null;
  const startLo = buildLoadout(data, profile, base);
  const shop = opts.allowItemChanges && opts.shopItems !== false ? shopItemsFor(data, startLo) : [];
  const failed = new Map<string, number>();
  const weights = opponents.map((o) => Math.max(0, o.weight ?? 1));
  const byDamage = opts.goal === 'damage';
  let damageRef = opts.damageRef;
  let worth = opts.table === false ? undefined : data.placement?.[byDamage ? 'damage' : 'win'];

  function* evaluate(lo: Loadout, placements: Placement[], parent: number | null, change: string, reason: string): Generator<OptimizeProgress, Candidate, ScoredBattle[] | undefined> {
    const id = candidates.length;
    const sums: OpponentSummary[] = [];
    // A driver with workers (src/ui/workers) answers this with every battle's result, in job order; a plain
    // driver answers nothing and the battles run here, one per yield.
    const request: BattleRequest = {
      profile: lo.profile,
      layout: lo.layoutData,
      jobs: opponents.flatMap((_, opponent) => Array.from({ length: opts.seeds }, (_, k) => ({ opponent, seed: opts.seedBase + k }))),
    };
    const ran = yield { candidate: id, battles, totalBattles: total, best, current, latest: candidates.at(-1) ?? null, candidates, warnings, request };
    if (ran && ran.length !== request.jobs.length) throw new Error(`Expected ${request.jobs.length} battle results, got ${ran.length}.`);
    for (const [oi, o] of opponents.entries()) {
      const matches: MatchScore[] = [];
      const breakdown: Breakdown = { myDamage: {}, foeDamage: {}, items: {} };
      for (let k = 0; k < opts.seeds; k++) {
        const r = ran ? ran[oi * opts.seeds + k]! : scoredBattle(runBattle(lo, o.enemy, { mode: opts.mode, durationS: opts.durationS, seed: opts.seedBase + k, trace: false }), o.enemy.length);
        matches.push(matchScore(r, opts.shieldWeight));
        addToBreakdown(breakdown, r);
        battles++;
        if (!ran) yield { candidate: id, battles, totalBattles: total, best, current, latest: candidates.at(-1) ?? null, candidates, warnings };
      }
      sums.push(summarize(o.name, matches, breakdown));
    }
    if (byDamage) {
      damageRef ??= Math.max(1, wmean(sums.map((s) => s.dealt), weights));
      for (const s of sums) {
        for (const m of s.matches) m.score = damageScore(m.dealt, damageRef);
        s.meanScore = damageScore(s.dealt, damageRef);
      }
    }
    if (ran) yield { candidate: id, battles, totalBattles: total, best, current, latest: candidates.at(-1) ?? null, candidates, warnings };
    const c: Candidate = {
      id,
      parent,
      change,
      reason,
      placements,
      value: buildValue(lo).total,
      opponents: sums,
      meanScore: wmean(sums.map((s) => s.meanScore), weights),
      objective: wmean(sums.map((s) => (byDamage || opts.balance === false ? s.meanScore : balanced(s.meanScore))), weights),
      winRate: wmean(sums.map((s) => s.winRate), weights),
      diagnosis: diagnose(lo, sums),
      links: totalLinks(lo),
      accepted: false,
      ...(opts.runLabel !== undefined ? { run: opts.runLabel } : {}),
    };
    candidates.push(c);
    return c;
  }

  /** Tries out many arrangements of this bag with a few fights each: what correct() needs to know what its connections are worth here. */
  function* tryOut(table: PlacementWorth, placements: Placement[]): Generator<OptimizeProgress, Tryout[], ScoredBattle[] | undefined> {
    const seeds = Math.ceil(TRYOUT.fights / opponents.length);
    const each = seeds * opponents.length;
    const n = Math.min(TRYOUT.most, Math.floor((TRYOUT_SHARE * opts.iterations * opponents.length * opts.seeds) / each));
    if (n < TRYOUT.round) return [];
    total += n * each;
    const mine = new Rng(`${opts.searchSeed}|tryouts`);
    const tried: Tryout[] = [];
    let w = table;
    for (let k = 0; k < n; k++) {
      if (k && k % TRYOUT.round === 0) w = correct(table, tried);
      const [found] = searchByTable(w, startLo, placements, mine, { keep: 1, steps: 6000, shake: SHAKE[byDamage ? 'damage' : 'win'] });
      const lo = found && fits(found.placements);
      if (!lo) {
        total -= each;
        continue;
      }
      const progress = () => ({ candidate: candidates.length, battles, totalBattles: total, best, current, latest: candidates.at(-1) ?? null, candidates, warnings });
      // Other fights than the ones builds are scored by, or the search would start from what those happen to like.
      const jobs = opponents.flatMap((_, opponent) => Array.from({ length: seeds }, (_, s) => ({ opponent, seed: opts.seedBase + opts.seeds + s })));
      const request: BattleRequest = { profile: lo.profile, layout: lo.layoutData, jobs };
      let ran = yield { ...progress(), request };
      if (!ran) {
        ran = [];
        for (const j of jobs) {
          const { enemy } = opponents[j.opponent]!;
          ran.push(scoredBattle(runBattle(lo, enemy, { mode: opts.mode, durationS: opts.durationS, seed: j.seed, trace: false }), enemy.length));
          battles++;
          yield progress();
        }
      } else battles += ran.length;
      const by = opponents.map((_, o) => mean(ran!.slice(o * seeds, (o + 1) * seeds).map((r) => (byDamage ? r.player.damageDealt : matchScore(r, opts.shieldWeight).score))));
      const y = wmean(by, weights);
      tried.push({ c: countConnections(lo), y: byDamage ? Math.log(Math.max(1, y)) : y / 100 });
    }
    return tried;
  }

  const { warnings, guarded } = skinQuestGuard(data, profile, startLo, !!opts.keepSkinQuests);
  const fits: Fits = Object.assign(
    (placements: Placement[]) => {
      const lo = tryLayout(data, profile, base, placements);
      return lo && guarded.every((s) => checkSkinQuest(lo, s).status === 'met') ? lo : null;
    },
    { data, build: (placements: Placement[]) => buildLoadout(data, profile, { ...base, placements }), worth },
  );

  const start: Candidate = yield* evaluate(startLo, base.placements.map((p, i) => ({ ...p, id: p.id ?? `${p.item}#${i + 1}` })), opts.startParent ?? null, opts.startParent !== undefined ? `start of run ${opts.runLabel ?? ''}: best build so far` : 'starting build', '');
  start.accepted = true;
  let cur: Candidate = start;
  let top: Candidate = start;
  current = cur;
  best = top;
  let stall = 0; // builds since the best last improved
  let kick = opts.shakeUp?.size ?? 0;
  const table = worth;
  const known = table && opts.tryouts !== false ? yield* tryOut(table, start.placements) : [];
  // The table's best layouts of the same items first: they count as builds tried. With tryouts, in a few rounds: each one's fights correct the table for the next.
  const most = Math.min(TABLE_BUILDS, Math.floor(opts.iterations / 3));
  const fought = new Set([shapeOf(start.placements)]);
  let done = 0;
  for (let round = 0; table && round < (known.length ? TABLE_ROUNDS : 1); round++) {
    if (round && done + most > opts.iterations / 2) break;
    if (known.length) fits.worth = worth = correct(table, known);
    for (const o of tableLayouts(data, profile, base, start.placements, worth!, rng, fits, most)) {
      if (fought.has(shapeOf(o.placements))) continue;
      fought.add(shapeOf(o.placements));
      const c: Candidate = yield* evaluate(o.lo, o.placements, start.id, 'rearrange the bag', 'its connections are worth the most, by what fights have shown');
      done++;
      const y = byDamage ? Math.log(Math.max(1, wmean(c.opponents.map((s) => s.dealt), weights))) : c.meanScore / 100;
      if (known.length) known.push({ c: countConnections(o.lo), y, weight: TRYOUT.scored });
      if (c.objective <= top.objective) continue;
      c.accepted = true;
      top = c;
      cur = c;
      current = c;
      best = c;
    }
  }
  for (let i = done; i < opts.iterations; i++) {
    if (opts.shakeUp && stall >= opts.shakeUp.patience) {
      // Stuck: several changes in a row from the best build, kept whatever they score.
      let from: Candidate = top;
      const changes: string[] = [];
      let last: Move | null = null;
      for (let k = 0; k < kick; k++) {
        const m = neighbour(rng, data, profile, base, from, opts, shop, failed, fits);
        if (!m) break;
        last = m;
        changes.push(m.change);
        from = { ...from, placements: m.placements };
      }
      if (last) {
        const c: Candidate = yield* evaluate(last.lo, last.placements, top.id, changes.join('; '), `shake-up: ${stall} builds without a better best, so ${changes.length} changes at once from the best build (kept even if worse)`);
        c.accepted = true;
        cur = c;
        current = cur;
        stall = 0;
        kick += 1;
        if (c.objective > top.objective) {
          top = c;
          best = top;
          kick = opts.shakeUp.size;
        }
        continue;
      }
    }
    const n = neighbour(rng, data, profile, base, cur, opts, shop, failed, fits);
    if (!n) {
      warnings.push(`Stopped after ${candidates.length} builds: no allowed change was found (everything tried would break a skin quest, lose dot links or go over the value budget).`);
      break;
    }
    const c: Candidate = yield* evaluate(n.lo, n.placements, cur.id, n.change, n.reason);
    const temp = opts.temperature * (1 - i / Math.max(1, opts.iterations));
    // Fewer dot links must win outright; otherwise a change may cost up to the temperature.
    if (c.links < cur.links ? c.objective > cur.objective : c.objective >= cur.objective - temp) {
      c.accepted = true;
      cur = c;
      current = cur;
    } else if (n.replaced) failed.set(n.replaced, (failed.get(n.replaced) ?? 0) + 1);
    if (c.objective > top.objective || (c.objective === top.objective && c.links > top.links)) {
      if (c.objective > top.objective) {
        stall = 0;
        kick = opts.shakeUp?.size ?? 0;
      } else stall++;
      top = c;
      best = top;
    } else stall++;
  }
  // Clean-up: an item doing nothing (Golden Pig with no Tool under its dots, a shop-only card) gets one or two
  // moves that make it work (moving the item in its way too), or is dropped when nothing works. Each fix is
  // scored and kept unless it costs more than 1 point; every idle item gets its turn.
  const tried = new Set<string>();
  for (let pass = 0; pass < (opts.cleanup === false ? 0 : 12); pass++) {
    const lo = fits(top.placements);
    if (!lo) break;
    const idle = idleItems(data, lo, top.placements).filter((k) => !tried.has(top.placements[k]!.id!));
    if (!idle.length) break;
    const k = idle[0]!;
    const p = top.placements[k]!;
    tried.add(p.id!);
    const name = data.items.get(p.item)?.name ?? p.item;
    const moved = fixIdle(data, profile, base, fits, top.placements, k, top.links);
    const dropped = top.placements.filter((_, j) => j !== k);
    const dropLo = moved ? null : fits(dropped);
    const fix = moved ?? (dropLo ? { placements: dropped, lo: dropLo, change: `drop ${name}`, reason: `${name} does nothing in this build and no one- or two-move fix makes it work` } : null);
    if (!fix) continue;
    total += opponents.length * opts.seeds;
    const c: Candidate = yield* evaluate(fix.lo, fix.placements, top.id, fix.change, `clean-up: ${fix.reason}`);
    if (c.objective >= top.objective - 1) {
      c.accepted = true;
      top = c;
      best = top;
    }
  }
  return { candidates, start, best: top, warnings, ...(byDamage ? { damageRef } : {}) };
}

/** How several search runs are combined (user, 2026-10-20). */
export interface RunPlan {
  /** parallel: every run starts from my build; series: each starts from the run before's best. */
  first: 'parallel' | 'series';
  /** Runs in the first stage. */
  a: number;
  /** Then from each first-stage run's best, this many runs of the other kind (0 = none): 3 and 3 make 3 + 9. */
  b: number;
}

/**
 * Several search seeds in one list. `chain`: each run starts from the best build of the run before (seed 1's
 * best feeds seed 2 …); otherwise every run starts from the original build. Seeds are searchSeed, searchSeed + 1 …
 */
export function* optimizeMany(
  data: GameData,
  profile: Profile,
  base: LayoutData,
  opponents: Opponent[],
  opts: OptimizeOptions,
  runs: number,
  chain: boolean,
): Generator<OptimizeProgress, OptimizeResult, ScoredBattle[] | undefined> {
  return yield* optimizeStaged(data, profile, base, opponents, opts, { first: chain ? 'series' : 'parallel', a: runs, b: 0 });
}

/**
 * Staged runs: `a` runs (parallel or in series), then from each of their bests `b` runs of the other kind.
 * Parallel then series: each first run's best starts a chain of b runs. Series then parallel: each run of the
 * chain's best starts b runs of its own. Every build tried is in one list; the best of all wins.
 */
export function* optimizeStaged(
  data: GameData,
  profile: Profile,
  base: LayoutData,
  opponents: Opponent[],
  opts: OptimizeOptions,
  plan: RunPlan,
): Generator<OptimizeProgress, OptimizeResult, ScoredBattle[] | undefined> {
  const sink: Candidate[] = [];
  const warnings: string[] = [];
  let best: Candidate | null = null;
  let start: Candidate | null = null;
  let done = 0;
  let index = 0;
  let damageRef = opts.damageRef;
  const totalRuns = plan.a + plan.a * plan.b;
  const perRun = (opts.iterations + 1) * opponents.length * opts.seeds;
  const seed0 = typeof opts.searchSeed === 'number' ? opts.searchSeed : 0;
  /** One run from `from` (null = my build). */
  function* one(from: Candidate | null, label: string | number): Generator<OptimizeProgress, Candidate, ScoredBattle[] | undefined> {
    const k = index++;
    const gen = optimize(data, profile, from ? { ...base, placements: from.placements } : base, opponents, {
      ...opts,
      searchSeed: typeof opts.searchSeed === 'number' ? seed0 + k : `${opts.searchSeed}#${k}`,
      sink,
      damageRef,
      runLabel: label,
      ...(from ? { startParent: from.id } : {}),
    });
    let r = gen.next();
    let runBattles = 0;
    while (!r.done) {
      runBattles = r.value.battles;
      const sent: ScoredBattle[] | undefined = yield { ...r.value, battles: done + r.value.battles, totalBattles: perRun * totalRuns, best: best && r.value.best && best.objective >= r.value.best.objective ? best : r.value.best };
      r = gen.next(sent);
    }
    done += runBattles;
    start ??= r.value.start;
    damageRef ??= r.value.damageRef;
    if (!best || r.value.best.objective > best.objective) best = r.value.best;
    for (const w of r.value.warnings) if (!warnings.includes(w)) warnings.push(w);
    return r.value.best;
  }
  const series = plan.first === 'series';
  let prev: Candidate | null = null;
  for (let i = 0; i < plan.a; i++) {
    const firstBest: Candidate = yield* one(series ? prev : null, plan.b ? String(i + 1) : i + 1);
    prev = firstBest;
    // The other kind, from this run's best: a chain (after parallel), or separate runs (after series).
    let chainFrom: Candidate = firstBest;
    for (let j = 0; j < plan.b; j++) {
      const b2: Candidate = yield* one(series ? firstBest : chainFrom, `${i + 1}.${j + 1}`);
      chainFrom = b2;
    }
  }
  return { candidates: sink, start: start!, best: best!, warnings, ...(damageRef !== undefined ? { damageRef } : {}) };
}
