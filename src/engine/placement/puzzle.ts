/**
 * Placement puzzles: a strong build's items, or random gear and items, and a bag of one of the class's sizes, made from a seed. The same seed gives the same
 * puzzle everywhere: the site's Puzzle page, the Discord bot that scores entries, and the training of the placement
 * table (tools/placement). Every puzzle is played with the same made-up account, so nobody's own stats matter.
 *
 * Heroes, gear and items are drawn by rank (each id gets its own random number from the seed, the lowest win), so a
 * new item in the data leaves most puzzles as they were.
 */
import { distinctRotations, shopItemsFor, tryLayout } from '../optimize';
import { sizeMask } from '../bag';
import type { GameData, Gear, Item } from '../loader';
import { buildLoadout } from '../loadout';
import type { LayoutData, Profile, StrongBuild } from '../model';
import { Rng } from '../rng';
import { puzzleResult } from './score';

type Placement = LayoutData['placements'][number];

/** What a puzzle asks for: the most damage to the target dummy, or beating an opponent. */
export type PuzzleGoal = 'damage' | 'win';

export interface Puzzle {
  seed: string;
  goal: PuzzleGoal;
  profile: Profile;
  /** The bag and its items in random spots (what evenOut goes by; the Puzzle page starts with them all in the storage). Only x, y and rotation may change. */
  layout: LayoutData;
  /** Who to beat (goal 'win'): a strong build with the same made-up account. */
  opponent?: { name: string; profile: Profile; layout: LayoutData };
}

export interface PuzzleOptions {
  goal?: PuzzleGoal;
  /** Deal the items of a strong build (data/strong_builds.yaml), or random gear and items. */
  strong?: boolean;
  /** Random deals: shop items on top of the gear. */
  items?: number;
  /** The bag: "full", or one of the class's smaller ones (config bag.sizes, "x26" …). Left out = the seed decides. */
  size?: string;
}

/** Smaller bags since this day (a player's idea, 2026-12-29): the puzzles before it had been played already. */
const SIZES_FROM = 'daily-2026-12-31';
/** Smaller bags are filled up to this share, so there's room to move things around. */
const FILL = 0.9;

/** Items dealt with dots, and weapons, so that where things go matters. */
const WITH_DOTS = 4;
const WEAPONS = 3;
const ITEMS = 10;

function draw<T extends { id: string }>(seed: string, what: string, from: readonly T[], n: number): T[] {
  return from
    .map((x) => ({ x, r: new Rng(`${seed}|${what}|${x.id}`).next() }))
    .sort((a, b) => a.r - b.r || (a.x.id < b.x.id ? -1 : 1))
    .slice(0, n)
    .map((o) => o.x);
}

/** Every item put somewhere random that fits, or null when that didn't work out. */
export function scatter(data: GameData, profile: Profile, base: LayoutData, items: readonly Placement[], rng: Rng): Placement[] | null {
  const { width, height } = buildLoadout(data, profile, { ...base, placements: [] }).bag;
  const size = (p: Placement) => (data.items.get(p.item) ?? data.gear.get(p.item))?.shape?.length ?? 1;
  for (let attempt = 0; attempt < 60; attempt++) {
    const placed: Placement[] = [];
    // Big ones first, or there's often no room left for them.
    for (const p of rng.sample(items, items.length).sort((a, b) => size(b) - size(a))) {
      const turns = distinctRotations(data, p.item);
      const at = Array.from({ length: 60 }).reduce<Placement | null>((found) => {
        if (found) return found;
        const c = { ...p, x: rng.int(width), y: rng.int(height), rotation: turns[rng.int(turns.length)]! };
        return tryLayout(data, profile, base, [...placed, c]) ? c : null;
      }, null);
      if (!at) break;
      placed.push(at);
    }
    // Back in the order dealt, so the order says nothing about the spots.
    if (placed.length === items.length) return items.map((p) => placed.find((q) => q.id === p.id)!);
  }
  return null;
}

type GearIds = { weapon?: string; shield?: string; rings: string[]; gloves: string[] };

/** The made-up account every puzzle is played with: the same stats for everyone, legendary gear unless a strong build says more. */
function accountWith(hero: string, gear: GearIds, extra: Pick<StrongBuild, 'mythic' | 'artifact' | 'pets'> = {}): Profile {
  const ref = (id: string) => ({ id, rarity: extra.mythic?.includes(id) ? ('mythic' as const) : ('legendary' as const), tier: 0, level: 1 });
  return {
    basic_stats: { hp: '1M', atk: '100K', initial_block: 0 },
    detailed_stats: {},
    heroes: [{ id: hero, stars: 5, links: [], skin: null }],
    active_hero: hero,
    gear: { weapon: gear.weapon ? ref(gear.weapon) : null, shield: gear.shield ? ref(gear.shield) : null, rings: gear.rings.map(ref), gloves: gear.gloves.map(ref) },
    pets: (extra.pets ?? []).map((p) => ({ ...p, active: true })),
    owned_pets: [],
    artifacts: gear.weapon && extra.artifact !== undefined ? [{ id: gear.weapon, stars: extra.artifact }] : [],
    relics: [],
    aura: null,
    auras: [],
    skins: [],
    equipped_skins: [],
    skin_quests_done: [],
  };
}

/** A strong build as a profile and a bag. */
export function fromStrongBuild(b: StrongBuild): { profile: Profile; layout: LayoutData } {
  const placements = b.bag.map((line, i): Placement => {
    const [item, x, y, rotation] = line.split(' ') as [string, string, string, string];
    return { id: `p${i + 1}`, item, x: Number(x), y: Number(y), rotation: Number(rotation) as Placement['rotation'], supply: false };
  });
  return { profile: accountWith(b.hero, b.gear, b), layout: { hero: b.hero, placements } };
}

/** The opponent's HP and ATK as a multiple of mine: steps of a quarter doubling, from 1/16 to 16 times. */
const STEPS = 32;
/** The match score the bag as dealt should end up at. */
const CLOSE = -25;
const strength = (step: number) => 2 ** ((step - STEPS / 2) / 4);

/**
 * Makes it a close fight: the opponent gets the most HP and ATK that the bag as dealt still nearly holds out against.
 * Otherwise most puzzles would be won, or lost, whatever goes where.
 */
function evenOut(data: GameData, p: Puzzle & { opponent: NonNullable<Puzzle['opponent']> }): Puzzle {
  const at = (step: number): Puzzle => {
    const profile = { ...p.opponent.profile, basic_stats: { hp: Math.round(1e6 * strength(step)), atk: Math.round(1e5 * strength(step)), initial_block: 0 } };
    return { ...p, opponent: { ...p.opponent, profile } };
  };
  // Stronger opponent, lower score: halve the range until the step where the dealt bag goes from winning to losing.
  let [win, lose] = [0, STEPS];
  while (lose - win > 1) {
    const mid = (win + lose) >> 1;
    if (puzzleResult(data, at(mid), p.layout.placements, { fights: 3, seedBase: 1 }) > 0) win = mid;
    else lose = mid;
  }
  // Three fights can be lucky: check with more, and take a few steps where it's still too easy or hopeless.
  let best = { step: lose, off: Infinity };
  for (let k = 0, step = lose; k < 4 && step >= 0 && step <= STEPS; k++) {
    const r = puzzleResult(data, at(step), p.layout.placements, { fights: 8, seedBase: 101 });
    const off = Math.abs(r - CLOSE);
    if (off >= best.off) break;
    best = { step, off };
    if (off <= 35) break;
    step += r > CLOSE ? 1 : -1;
  }
  return at(best.step);
}

/**
 * The puzzle of a seed. Today's puzzles always deal a strong build's items; others are strong or random, half each
 * (random ones teach the table about items no strong build has yet). Half of all puzzles have an opponent to beat.
 */
export function makePuzzle(data: GameData, seed: string, opts: PuzzleOptions = {}): Puzzle {
  const coin = (what: string) => new Rng(`${seed}|${what}`).next() < 0.5;
  const pool = data.strong_builds.map((b, i) => ({ ...b, id: `${b.hero}:${b.name}:${i}` }));
  const goal = opts.goal ?? (pool.length > 1 && coin('goal') ? 'win' : 'damage');
  const strong = pool.length > 1 && (opts.strong ?? (seed.startsWith('daily-') || coin('strong')));
  const dealt = strong ? draw(seed, 'strong', pool, 1)[0]! : null;
  const rival = goal === 'win' ? draw(seed, 'opponent', pool.filter((b) => b.id !== dealt?.id), 1)[0] : undefined;
  const cellsOf = (id: string) => (data.items.get(id) ?? data.gear.get(id))?.shape?.length ?? 1;
  /** An empty bag for this hero. */
  const bagOf = (hero: string): { base: LayoutData; cells: number } => {
    const sizes = data.config?.bag.sizes[data.heroes.get(hero)!.class as 'warrior'] ?? {};
    const old = seed.startsWith('daily-') && seed < SIZES_FROM;
    const size = opts.size ?? (old ? 'full' : draw(seed, 'size', ['full', ...Object.keys(sizes)].map((id) => ({ id })), 1)[0]!.id);
    const mask = sizes[size] ? sizeMask(sizes[size]) : null;
    return { base: { hero, placements: [], ...(mask ? { bag: { mask } } : {}) }, cells: mask ? Math.floor(mask.filter((v) => v).length * FILL) : Infinity };
  };
  const total = (items: readonly { item: string }[]) => items.reduce((a, p) => a + cellsOf(p.item), 0);
  const done = (profile: Profile, layout: LayoutData): Puzzle => {
    if (!rival) return { seed, goal: 'damage', profile, layout };
    const opponent = { name: `${data.heroes.get(rival.hero)?.name ?? rival.hero}: ${rival.name}`, ...fromStrongBuild(rival) };
    return evenOut(data, { seed, goal, profile, layout, opponent });
  };

  if (dealt) {
    const { profile, layout } = fromStrongBuild(dealt);
    const { base, cells } = bagOf(dealt.hero);
    if (!base.bag) {
      const placements = scatter(data, profile, base, layout.placements, new Rng(`${seed}|scatter`));
      if (placements) return done(profile, { ...base, placements });
    } else {
      // A smaller bag gets the gear and as many of the items as it has room for.
      const isGear = (p: Placement) => data.gear.has(p.item);
      const items = draw(seed, 'some', layout.placements.filter((p) => !isGear(p)) as (Placement & { id: string })[], Infinity);
      const all = [...layout.placements.filter(isGear), ...items];
      for (let n = all.length; n > all.length - items.length; n--) {
        const some = all.slice(0, n);
        const placements = total(some) <= cells ? scatter(data, profile, base, some, new Rng(`${seed}|scatter|${n}`)) : null;
        if (placements) return done(profile, { ...base, placements });
      }
    }
  }

  const hero = draw(seed, 'hero', [...data.heroes.values()], 1)[0]!;
  const gearOf = (slot: Gear['slot'], n: number) => draw(seed, slot, [...data.gear.values()].filter((g) => g.slot === slot && g.shape), n).map((g) => g.id);
  const [weapon, shield, rings, gloves] = [gearOf('weapon', 1), gearOf('shield', 1), gearOf('ring', 2), gearOf('glove', 2)];
  const profile = accountWith(hero.id, { weapon: weapon[0], shield: shield[0], rings, gloves });
  const { base, cells } = bagOf(hero.id);
  const shop = shopItemsFor(data, buildLoadout(data, profile, base));
  // A bag that turns out too full is dealt again with fewer items.
  for (let n = opts.items ?? ITEMS; n >= 1; n--) {
    const picked: Item[] = draw(seed, 'dots', shop.filter((i) => i.dots.length > 0), Math.min(WITH_DOTS, n));
    const more = (from: Item[], k: number) => picked.push(...draw(seed, 'items', from.filter((i) => !picked.includes(i)), Math.max(0, Math.min(k, n - picked.length))));
    more(shop.filter((i) => i.stats.damage), WEAPONS);
    more(shop, n);
    const all: Placement[] = [...weapon, ...shield, ...rings, ...gloves, ...picked.map((i) => i.id)].map((item, i) => ({ id: `p${i + 1}`, item, x: 0, y: 0, rotation: 0, supply: false }));
    const placements = total(all) <= cells ? scatter(data, profile, base, all, new Rng(`${seed}|scatter|${n}`)) : null;
    if (placements) return done(profile, { ...base, placements });
  }
  throw new Error(`No puzzle for "${seed}".`);
}
