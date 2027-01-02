/**
 * The wide parity check for engine changes: one line with a hash per result, over everything the engine gives out, from
 * fixed seeds. Any line that differs before and after a change = the change altered a result.
 *
 *   npx tsx tools/bench/parity-wide.ts [part …] > before.txt      (no part = all of them, about two minutes)
 *
 * parity.ts fights random bags against the bench opponents; this one adds arena fights between real builds (pets, skins,
 * blessings, skill links, artifacts, enhanced slots), every item and gear piece in random builds, raids, gauntlets, boss
 * rushes and typed-in monsters, the replay's frames, Monte Carlo totals, the optimizer's results, puzzles and arena
 * scores, stats and checks, the game data as loaded, save files, build codes and screenshots.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { arenaPuzzle, arenaScore } from '../../src/engine/arena/puzzle';
import { type ArenaEntry, blessingChoices, blessingOf, entryIssues, fromArenaBuild, leagueList, limitsOf, linkChoices, loadoutOf, sideOf, skinChoices } from '../../src/engine/arena/league';
import { realismOf } from '../../src/engine/arena/realism';
import { damageOf } from '../../src/engine/arena/standings';
import { footprintOf, placeFootprint, type Rotation } from '../../src/engine/bag';
import { type BattleOptions, battleStartStats, runBattle } from '../../src/engine/combat/battle';
import { runMonteCarlo } from '../../src/engine/combat/montecarlo';
import type { EnemyInput } from '../../src/engine/combat/enemy';
import { carriedCounterSources, carryOverAtkSources, heroSkillSources } from '../../src/engine/combat/skillSources';
import { syncSpawnPlacements, wantedSpawns } from '../../src/engine/combat/spawns';
import { withTestStats } from '../../src/engine/combat/setup';
import { buildSynergyReport } from '../../src/engine/effects/synergy';
import { bestSlots } from '../../src/engine/enhanced';
import type { GameData, Gear } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { type Loadout, buildLoadout } from '../../src/engine/loadout';
import type { Config, LayoutData, Profile } from '../../src/engine/model';
import { type OptimizeOptions, type Opponent, optimize, optimizeStaged } from '../../src/engine/optimize';
import { fromStrongBuild, makePuzzle } from '../../src/engine/placement/puzzle';
import { opponentOf, puzzleResult } from '../../src/engine/placement/score';
import { Rng } from '../../src/engine/rng';
import { readAccount, readBuild, writeAccount, writeBuild } from '../../src/engine/saves';
import { DEFAULT_PARTS, decodeBuildCode, encodeBuildCode } from '../../src/engine/saves/buildCode';
import { type RgbaImage, catalogFrom, findBags, matchBlessingShot, readBlessingShot, recognizeItems } from '../../src/engine/screenshot';
import { aggregateStats } from '../../src/engine/stats';
import { validateLoadout } from '../../src/engine/validate';
import { loadInputs, readImage } from './bench';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { data } = loadInputs();

/** Everything JSON leaves out or writes as something else, spelled out (Maps, Sets, functions, NaN, Infinity, -0, undefined). */
const exact = (_k: string, v: unknown): unknown =>
  v instanceof Map
    ? { map: [...v] }
    : v instanceof Set
      ? { set: [...v] }
      : typeof v === 'number' && (!Number.isFinite(v) || Object.is(v, -0))
        ? `number ${Object.is(v, -0) ? '-0' : v}`
        : v === undefined
          ? 'undefined'
          : typeof v === 'function'
            ? 'function'
            : v;
const hash = (x: unknown) => createHash('sha1').update(JSON.stringify(x, exact) ?? 'nothing').digest('hex').slice(0, 12);
const line = (name: string, f: () => unknown) => {
  let out: string;
  try {
    out = hash(f());
  } catch (e) {
    out = `error ${(e as Error).message.slice(0, 80)}`;
  }
  console.log(`${name} ${out}`);
};

/** One fight, three ways: with the log and the replay's frames, plain, and without the breakdown. */
function fight(name: string, lo: Loadout, enemies: EnemyInput[], opts: BattleOptions) {
  line(`${name} log+frames`, () => runBattle(lo, enemies, { ...opts, log: true, frames: true }));
  line(`${name} plain`, () => runBattle(lo, enemies, opts));
  line(`${name} no-trace`, () => runBattle(lo, enemies, { ...opts, trace: false }));
}

/** A build with a random hero, gear, pets, skins, blessings, links and bag. Takes its items from `queue`, so every one gets its turn. */
function randomEntry(rng: Rng, league: string, queue: { items: string[]; gear: Record<Gear['slot'], string[]> }): ArenaEntry {
  const limits = limitsOf(data, league, 'parity')!;
  const hero = rng.pick([...data.heroes.keys()])!;
  const next = (slot: Gear['slot']) => {
    const id = queue.gear[slot].shift()!;
    queue.gear[slot].push(id);
    return id;
  };
  const gear = { weapon: next('weapon'), shield: next('shield'), rings: [next('ring'), next('ring')], gloves: [next('glove'), next('glove')] };
  const placements: ArenaEntry['placements'] = [];
  const occupied = new Set<string>();
  const put = (item: string): boolean => {
    const fp = footprintOf((data.items.get(item) ?? data.gear.get(item))!);
    if (!fp) return true;
    for (let t = 0; t < 60; t++) {
      const at = { x: rng.int(8), y: rng.int(6), rotation: (rng.int(4) * 90) as Rotation };
      const { cells } = placeFootprint(fp, at);
      if (cells.some((c) => c.x < 0 || c.y < 0 || c.x > 7 || c.y > 5 || occupied.has(`${c.x},${c.y}`))) continue;
      cells.forEach((c) => occupied.add(`${c.x},${c.y}`));
      placements.push({ id: `p${placements.length + 1}`, item, ...at, supply: false });
      return true;
    }
    return false;
  };
  [gear.weapon, gear.shield, ...gear.rings, ...gear.gloves].forEach(put);
  for (let k = 0; k < 14; k++) {
    const item = queue.items.shift()!;
    // No room: first in line for the next build.
    if (!put(item)) {
      queue.items.unshift(item);
      break;
    }
    queue.items.push(item);
  }
  const links = linkChoices(data, limits, hero);
  return {
    hero,
    gear,
    mythic: rng.chance(60) ? [gear.weapon, gear.shield, ...gear.rings, ...gear.gloves] : [gear.weapon],
    pets: rng.sample([...data.pets.keys()], 3),
    links: rng.sample(links.skills, links.open),
    placements,
    blessings: rng.sample(blessingChoices(data, hero).map((b) => b.id).filter((id) => blessingOf(data, limits, id)), limits.blessings),
    skins: rng.sample(skinChoices(data, hero).map((s) => s.id), 2),
    slots: rng.sample(Array.from({ length: 48 }, (_, i) => ({ x: i % 8, y: Math.floor(i / 8) })), 4),
  };
}

const randomEntries = (() => {
  let made: ArenaEntry[] | null = null;
  return (): ArenaEntry[] => {
    if (made) return made;
    const rng = new Rng('parity-wide');
    const shuffled = (xs: string[]) => rng.sample(xs, xs.length);
    const slot = (s: Gear['slot']) => shuffled([...data.gear.values()].filter((g) => g.slot === s && g.shape).map((g) => g.id));
    const queue = { items: shuffled([...data.items.values()].filter((i) => i.shape).map((i) => i.id)), gear: { weapon: slot('weapon'), shield: slot('shield'), ring: slot('ring'), glove: slot('glove') } };
    return (made = Array.from({ length: 90 }, () => randomEntry(rng, 'master', queue)));
  };
})();

const plainMonster: EnemyInput = { id: 'typed_in', name: 'Typed in', hp: '40M', atk: '120K', block: '2M', damage_reduction: 10, attacks: [], boss: false, starting_statuses: [], resistances: {}, vulnerabilities: {}, immunities: [], traits: [] };
const attack = { damage: '60K', cooldown: 1.5, accuracy: 85, hits: 2, crit_chance: 20 };
/** Monsters typed in by hand: weapons that inflict statuses, things they start with, what they resist and can't be hit by. */
const MONSTERS: EnemyInput[] = [
  {
    ...plainMonster,
    attacks: [
      { ...attack, name: 'Claw', on_hit: [{ status: 'burn', stacks: 3 }, { status: 'freeze', stacks: 2.5, duration_s: 4 }] },
      { ...attack, name: 'Bite', cooldown: 0.9, hits: 1, on_hit: [{ status: 'stun', stacks: 1, duration_s: 0.5 }, { status: 'spike', stacks: 4, self: true }, { status: 'poison', stacks: 2 }] },
    ],
    starting_statuses: [{ status: 'spike', stacks: 20 }, { status: 'vamp', stacks: 15, duration: 10 }, { status: 'regen', stacks: 5 }],
  },
  {
    ...plainMonster,
    boss: true,
    attacks: [{ ...attack, name: 'Slam', damage: '400K', cooldown: 2.2 }],
    resistances: { burn_resistance: 40, poison_resistance: 25, stun_resistance: 50, all_debuff_resist: 10 },
    vulnerabilities: { attack_dmg_vulnerability: 20, crit_vulnerability: 15, burn_vulnerability: 30 },
    immunities: ['poison', 'execute'],
    berserk: false,
  },
  { ...plainMonster, hp: '3M', block: 0, damage_reduction: 0, attacks: [{ ...attack, name: 'Sting', accuracy: 200 }], immunities: ['weapon_attack', 'hp_based'], traits: ['short_time_limit'] },
].map((m) => m as EnemyInput);

const LEAGUES = leagueList(data)
  .map((l) => l.id)
  .filter((l) => l !== 'random');

const PARTS: Record<string, () => void> = {
  data() {
    const res = loadGameDataFromDir(join(ROOT, 'data'));
    for (const [k, v] of Object.entries(res.data)) line(`data ${k}`, () => v);
    line('data issues', () => [res.issues, res.overrides, res.ok]);
  },

  /** Each league's builds against each other. */
  arena() {
    for (const league of LEAGUES) {
      const limits = limitsOf(data, league)!;
      const sides = data.arena_builds.filter((b) => b.league === league).map((b) => sideOf(data, limits, fromArenaBuild(b)));
      sides.forEach((me, i) => {
        for (const step of [1, 4]) {
          const foe = sides[(i + step) % sides.length]!;
          fight(`arena ${league} ${i} +${step}`, loadoutOf(data, me), [opponentOf(foe.profile, foe.layout)], { mode: 'arena', seed: 100 * i + step });
        }
      });
    }
  },

  /** Every item, gear piece, hero, pet and skin in random builds: against each other, and against monsters. */
  items() {
    const entries = randomEntries();
    const limits = limitsOf(data, 'master')!;
    entries.forEach((e, i) => {
      const side = sideOf(data, limits, e);
      const lo = loadoutOf(data, side);
      const foe = sideOf(data, limits, entries[(i + 1) % entries.length]!);
      fight(`items ${i} arena`, lo, [opponentOf(foe.profile, foe.layout)], { mode: 'arena', seed: i });
      fight(`items ${i} monster`, lo, [MONSTERS[i % MONSTERS.length]!], { seed: `m${i}`, durationS: 20 });
      // Two heroes, something already gained this run, and a smaller bag.
      const partner = [...data.heroes.keys()][i % data.heroes.size]!;
      const dual: LayoutData = { ...side.layout, partner_hero: partner, carried_atk: '50K', carried_counters: { echo: '3M' } };
      fight(`items ${i} two heroes`, buildLoadout(data, side.profile, dual), [MONSTERS[(i + 1) % MONSTERS.length]!], { mode: 'sandbox', seed: i, durationS: 12 });
    });
  },

  /** Raids, gauntlets, boss rushes and the target dummy. */
  modes() {
    const raid = data.enemies.get('raid_boss')!;
    const dummy = data.enemies.get('target_dummy')!;
    data.strong_builds.slice(0, 30).forEach((b, i) => {
      const { profile, layout } = fromStrongBuild(b);
      const withPets: Profile = { ...profile, pets: [...data.pets.keys()].slice(i % 8, (i % 8) + 3).map((id) => ({ id, stars: 1 + (i % 5), active: true })) };
      const lo = buildLoadout(data, withPets, layout);
      const foe = fromStrongBuild(data.strong_builds[i + 1]!);
      const player = opponentOf(foe.profile, foe.layout);
      fight(`raid ${i}`, lo, [raid], { mode: 'raid', seed: i });
      fight(`dummy ${i}`, lo, [dummy], { mode: 'target_dummy', seed: i });
      fight(`gauntlet ${i}`, lo, [{ ...MONSTERS[2]!, hp: '200K' }, { ...player, kind: 'monster' }, { ...MONSTERS[0]!, hp: '900K', block: 0 }, MONSTERS[1]!], { mode: 'gauntlet', seed: i });
      fight(`boss rush ${i}`, lo, [i % 2 ? player : MONSTERS[0]!], { mode: 'boss_rush', seed: i });
    });
  },

  /** The rule settings of data/config.yaml the other way round: what isn't the rule now must keep working too. */
  rules() {
    const c = data.config!;
    const combat = (x: Partial<Config['combat']>): Config => ({ ...c, combat: { ...c.combat, ...x } });
    const timing = (x: Partial<Config['timing']>): Config => ({ ...c, timing: { ...c.timing, ...x } });
    const others: Record<string, Config> = {
      'enemy first': timing({ side_order: 'enemy_first' }),
      'random order': timing({ side_order: 'random' }),
      'nothing queued': timing({ hit_queue_seconds: 0, recast_seconds: 0, spell_chain_seconds: 0, min_cooldown_seconds: 0.1 }),
      'damage added up': combat({ all_dmg_mode: 'separate', attack_vulnerability_mode: 'final', max_hp_hits_ignore_reduction: false, crit_rate_cap_pct: 100, status_crit_rate_cap_pct: 80, status_crit_dmg_per_rate_from: 'bonus' }),
      'end of tick': combat({ death_timing: 'end_of_tick', mutual_kill_winner: 'player', spell_chain_returns: true, chance_to_attack_rolls: 'per_hit', refund_carries_over: false }),
      'no chain': combat({ recast: { ...c.combat.recast, chain: false, status_reading_once_per_tick: false }, stun_resistance_mode: 'subtract', stun_reapply: 'add', stun_pauses_gear_skills: true, seal_gear_skill: 'stops', dmg_reduction_mode: 'final' }),
      'whole statuses': combat({ removal_unit: 'statuses', refill_rounding: 'ceil', heal_clears_delayed: 'healed', hp_below_waits_for_unseal: false, invincible_counts_as_full_hp: false, skill_hits_are_weapon_hits: false, skill_damage_gets_attack_dmg: false }),
      'a short chain': combat({ max_chain_depth: 6 }),
      'new fight, new clock': { ...c, multi_fight: { carry_cooldowns: false, berserk_per_fight: true }, berserk: { ...c.berserk, sides: { chapter: 'both', pvp: 'enemy' } } },
    };
    const limits = limitsOf(data, 'master')!;
    const sides = [...data.arena_builds.filter((b) => b.league === 'master').map(fromArenaBuild), ...randomEntries().slice(0, 30)].map((e) => sideOf(data, limits, e));
    for (const [name, config] of Object.entries(others)) {
      const ruled: GameData = { ...data, config };
      for (let i = 0; i < sides.length; i += 2) {
        const foe = sides[(i + 1) % sides.length]!;
        const player = opponentOf(foe.profile, foe.layout);
        const lo = loadoutOf(ruled, sides[i]!);
        line(`rules ${name} ${i} arena`, () => runBattle(lo, [player], { mode: 'arena', seed: i, log: true, frames: true }));
        line(`rules ${name} ${i} gauntlet`, () => runBattle(lo, [{ ...MONSTERS[2]!, hp: '200K' }, { ...MONSTERS[0]!, hp: '900K', block: 0 }, { ...MONSTERS[2]!, hp: '200K', immunities: [] }, MONSTERS[1]!], { mode: 'gauntlet', seed: i, trace: false }));
      }
    }
  },

  montecarlo() {
    const limits = limitsOf(data, 'master')!;
    const sides = data.arena_builds.filter((b) => b.league === 'master').map((b) => sideOf(data, limits, fromArenaBuild(b)));
    for (let i = 0; i < 4; i++) {
      const foe = sides[i + 2]!;
      line(`monte carlo arena ${i}`, () => runMonteCarlo(loadoutOf(data, sides[i]!), [opponentOf(foe.profile, foe.layout)], 20, { mode: 'arena', seed: i ? 5 * i : 'text' }));
      line(`monte carlo monster ${i}`, () => runMonteCarlo(loadoutOf(data, sides[i]!), [MONSTERS[i % 3]!], 20, { seed: i }));
    }
  },

  /** What's worked out without a fight: stats, links between items, checks, spawns, the numbers at the start of battle. */
  stats() {
    const limits = limitsOf(data, 'master')!;
    const sides = [...LEAGUES.flatMap((l) => data.arena_builds.filter((b) => b.league === l).map((b) => sideOf(data, limitsOf(data, l)!, fromArenaBuild(b)))), ...randomEntries().map((e) => sideOf(data, limits, e)), ...data.strong_builds.slice(0, 40).map(fromStrongBuild)];
    sides.forEach((s, i) => {
      const { data: _d, ...lo } = loadoutOf(data, s);
      const all: Loadout = { data, ...lo };
      line(`stats ${i} loadout`, () => lo);
      line(`stats ${i} numbers`, () => aggregateStats(all));
      line(`stats ${i} links`, () => buildSynergyReport(all));
      line(`stats ${i} checks`, () => validateLoadout(all, null));
      line(`stats ${i} sources`, () => [heroSkillSources(all), wantedSpawns(all), syncSpawnPlacements(all), carryOverAtkSources(all), carriedCounterSources(all)]);
      line(`stats ${i} start`, () => battleStartStats(all, MONSTERS[0]!, { seed: i }));
      line(`stats ${i} test stats`, () => aggregateStats(withTestStats(all, { crit_rate: 55, attack_dmg_increase: 80 })));
    });
  },

  optimizer() {
    const { profile, layout, opponents } = loadInputs();
    const limits = limitsOf(data, 'master')!;
    const arena = data.arena_builds.filter((b) => b.league === 'master').map((b) => sideOf(data, limits, fromArenaBuild(b)));
    const base: OptimizeOptions = { seeds: 2, iterations: 12, shieldWeight: 50, allowItemChanges: true, valueBudget: 1000, temperature: 4, seedBase: 1, searchSeed: 7 };
    const run = (name: string, p: Profile, l: LayoutData, foes: Opponent[], opts: Partial<OptimizeOptions>, staged = false) =>
      line(`optimizer ${name}`, () => {
        const gen = staged ? optimizeStaged(data, p, l, foes, { ...base, ...opts }, { first: 'parallel', a: 2, b: 1 }) : optimize(data, p, l, foes, { ...base, ...opts });
        let r = gen.next();
        while (!r.done) r = gen.next();
        return r.value;
      });
    const duel = (i: number): Opponent => ({ name: `Arena ${i}`, enemy: [opponentOf(arena[i]!.profile, arena[i]!.layout)] });
    const raid: Opponent[] = [{ name: 'Raid boss', enemy: [data.enemies.get('raid_boss')!] }];
    run('starter', profile, layout, opponents, {});
    run('starter shake-up', profile, layout, opponents, { shakeUp: { patience: 2, size: 2 }, temperature: 0, balance: false });
    run('starter in stages', profile, layout, opponents.slice(0, 2), { iterations: 4, searchSeed: 'text' }, true);
    run('arena', arena[1]!.profile, arena[1]!.layout, [duel(0), { ...duel(3), weight: 2 }], { mode: 'arena', keepSkinQuests: true });
    run('arena, same items', arena[4]!.profile, arena[4]!.layout, [duel(2)], { mode: 'arena', allowItemChanges: false, seeds: 4, iterations: 20 });
    run('arena, tried out first', arena[2]!.profile, arena[2]!.layout, [duel(1)], { mode: 'arena', allowItemChanges: false, seeds: 20, iterations: 60, tryouts: true });
    run('no table', arena[6]!.profile, arena[6]!.layout, [duel(5)], { mode: 'arena', table: false });
    run('raid', { ...profile, pets: [] }, { ...layout, placements: layout.placements.filter((p) => data.gear.has(p.item) || p.supply) }, raid, { mode: 'raid', goal: 'damage', shopItems: false });
    run('dummy', arena[3]!.profile, arena[3]!.layout, [{ name: 'Dummy', enemy: [data.enemies.get('target_dummy')!] }], { mode: 'target_dummy', goal: 'damage', startingEquipment: false });
  },

  /** Placement puzzles, arena puzzles and their scores. */
  puzzles() {
    for (const seed of ['daily-2026-12-20', 'daily-2026-12-31', 'daily-2027-01-03', 'free-1', 'free-2']) {
      line(`puzzle ${seed}`, () => {
        const p = makePuzzle(data, seed);
        return [p, puzzleResult(data, p, p.layout.placements, { fights: 6 })];
      });
    }
    line('puzzle random', () => makePuzzle(data, 'free-3', { deal: 'random', goal: 'damage' }));
    for (const league of [...LEAGUES, 'random'])
      line(`arena puzzle ${league}`, () => {
        const p = arenaPuzzle(data, `arena-${league}-2027-01-02`)!;
        return [p, arenaScore(data, p, p.others[0]!.entry, 1000, 4)];
      });
    for (const league of LEAGUES.slice(0, 2)) {
      const limits = limitsOf(data, league)!;
      const entries = data.arena_builds.filter((b) => b.league === league).map(fromArenaBuild);
      for (const [i, e] of entries.slice(0, 4).entries()) line(`arena entry ${league} ${i}`, () => [entryIssues(data, limits, e), realismOf(data, limits, e), damageOf(data, limits, e, entries.slice(0, 3)), bestSlots(data, sideOf(data, limits, e).profile, sideOf(data, limits, e).layout)]);
    }
  },

  /** Every saved file and build code of every version. */
  saves() {
    const dir = join(ROOT, 'tests', 'fixtures');
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort();
    for (const f of files.filter((x) => x.endsWith('.yaml') && (x.startsWith('saves') || x.startsWith('codes')))) {
      const text = readFileSync(join(dir, f), 'utf8');
      if (/profile|account/.test(f.split('/').at(-1)!)) line(`account ${f}`, () => [readAccount(text), writeAccount(readAccount(text).profile, null)]);
      else
        line(`build ${f}`, () => {
          const r = readBuild(text, { data });
          const saved = writeBuild(r.layout);
          const code = encodeBuildCode(parse(saved) as Record<string, unknown>, { ...DEFAULT_PARTS, battle: true });
          return [r, saved, code, decodeBuildCode(code)];
        });
    }
    for (const f of files.filter((x) => x.startsWith('codes') && x.endsWith('.txt'))) line(`code ${f}`, () => decodeBuildCode(readFileSync(join(dir, f), 'utf8')));
  },

  screenshots() {
    const cache = new Map<string, RgbaImage>();
    const sprite = (image: string) => {
      let s = cache.get(image);
      if (!s) cache.set(image, (s = readImage(join(ROOT, 'data', 'images', image))));
      return s;
    };
    const catalog = catalogFrom([...data.items.values(), ...data.gear.values()], sprite);
    const dir = join(ROOT, 'tests', 'fixtures', 'screenshots');
    for (const f of readdirSync(dir).filter((x) => /\.(png|jpe?g)$/.test(x)).sort())
      line(`screenshot ${f}`, () => {
        const img = readImage(join(dir, f));
        return findBags(img).map((bag) => [bag, recognizeItems(img, bag, catalog, { spriteScale: bag.spriteScale })]);
      });
    for (const f of readdirSync(join(dir, 'blessings')).sort())
      line(`blessings ${f}`, () => {
        const shot = readBlessingShot(readImage(join(dir, 'blessings', f)));
        return [shot, matchBlessingShot(shot, data as GameData)];
      });
  },
};

const wanted = process.argv.slice(2);
for (const part of wanted.length ? wanted : Object.keys(PARTS)) {
  const run = PARTS[part];
  if (!run) throw new Error(`No part "${part}" (parts: ${Object.keys(PARTS).join(', ')}).`);
  const t = performance.now();
  run();
  console.error(`${part}: ${((performance.now() - t) / 1000).toFixed(1)} s`);
}
