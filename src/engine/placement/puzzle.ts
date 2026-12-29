/**
 * Placement puzzles: a random hero, gear and items in random spots, made from a seed. The same seed gives the same
 * puzzle everywhere: the site's Puzzle page, the Discord bot that scores entries, and the training of the placement
 * table (tools/placement). Every puzzle is played with the same made-up account, so nobody's own stats matter.
 *
 * Heroes, gear and items are drawn by rank (each id gets its own random number from the seed, the lowest win), so a
 * new item in the data leaves most puzzles as they were.
 */
import { distinctRotations, shopItemsFor, tryLayout } from '../optimize';
import type { GameData, Gear, Item } from '../loader';
import { buildLoadout } from '../loadout';
import type { LayoutData, Profile } from '../model';
import { Rng } from '../rng';

type Placement = LayoutData['placements'][number];

export interface Puzzle {
  seed: string;
  profile: Profile;
  /** The bag as it's dealt. Only x, y and rotation may change. */
  layout: LayoutData;
}

export interface PuzzleOptions {
  /** Shop items dealt, on top of the gear. */
  items?: number;
}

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

export function makePuzzle(data: GameData, seed: string, opts: PuzzleOptions = {}): Puzzle {
  const hero = draw(seed, 'hero', [...data.heroes.values()], 1)[0]!;
  const gearOf = (slot: Gear['slot'], n: number) => draw(seed, slot, [...data.gear.values()].filter((g) => g.slot === slot && g.shape), n);
  const ref = (g: Gear) => ({ id: g.id, rarity: 'legendary' as const, tier: 0, level: 1 });
  const weapon = gearOf('weapon', 1);
  const shield = gearOf('shield', 1);
  const rings = gearOf('ring', 2);
  const gloves = gearOf('glove', 2);
  const profile: Profile = {
    basic_stats: { hp: '1M', atk: '100K', initial_block: 0 },
    detailed_stats: {},
    heroes: [{ id: hero.id, stars: 5, links: [], skin: null }],
    active_hero: hero.id,
    gear: { weapon: weapon[0] ? ref(weapon[0]) : null, shield: shield[0] ? ref(shield[0]) : null, rings: rings.map(ref), gloves: gloves.map(ref) },
    pets: [],
    owned_pets: [],
    artifacts: [],
    relics: [],
    aura: null,
    auras: [],
    skins: [],
    equipped_skins: [],
    skin_quests_done: [],
  };
  const base: LayoutData = { hero: hero.id, placements: [] };
  const shop = shopItemsFor(data, buildLoadout(data, profile, base));
  const count = opts.items ?? ITEMS;
  const gear = [...weapon, ...shield, ...rings, ...gloves];
  // A bag that turns out too full is dealt again with fewer items.
  for (let n = count; n >= 1; n--) {
    const picked: Item[] = draw(seed, 'dots', shop.filter((i) => i.dots.length > 0), Math.min(WITH_DOTS, n));
    const more = (from: Item[], k: number) => picked.push(...draw(seed, 'items', from.filter((i) => !picked.includes(i)), Math.max(0, Math.min(k, n - picked.length))));
    more(shop.filter((i) => i.stats.damage), WEAPONS);
    more(shop, n);
    const all: Placement[] = [...gear, ...picked].map((d, i) => ({ id: `p${i + 1}`, item: d.id, x: 0, y: 0, rotation: 0, supply: false }));
    const placements = scatter(data, profile, base, all, new Rng(`${seed}|scatter|${n}`));
    if (placements) return { seed, profile, layout: { ...base, placements } };
  }
  throw new Error(`No puzzle for "${seed}".`);
}
