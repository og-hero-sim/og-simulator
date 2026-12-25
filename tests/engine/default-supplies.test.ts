/** Default starting equipment: every hero of the class can bring it, whatever their stars (the owner, 2026-12-24). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GameData } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { availableSupplies, supplySummary, validateLoadout } from '../../src/engine/validate';
import { makeData, makeLoadout, makeProfile } from '../helpers';

const mark = { source: 'observed' as const, verified: false, date: '2026-12-24' };
const PROFILE = 'basic_stats: { hp: 1, atk: 1, initial_block: 0 }\nheroes: [{ id: beta, stars: 0 }, { id: gamma, stars: 0 }]\nactive_hero: beta\n';
const lo = (d: GameData, layout: string) => makeLoadout(d, makeProfile(d, PROFILE), layout);
const codes = (d: GameData, layout: string) => validateLoadout(lo(d, layout)).map((i) => i.code);
const BRING_SWORD = 'placements: [{ item: sword, x: 0, y: 0, supply: true }]';

describe('default starting equipment', () => {
  it('is locked without the mark and free for the whole class with it, at the normal cost', () => {
    const d = makeData();
    expect(codes(d, BRING_SWORD)).toContain('supply_locked');
    d.items.get('sword')!.default_supply = mark;
    expect(codes(d, BRING_SWORD)).toEqual([]);
    expect(supplySummary(lo(d, BRING_SWORD))!.used).toBe(d.config!.supply_cost.common);
    expect(availableSupplies(lo(d, 'placements: []')).find((s) => s.item.id === 'sword')).toMatchObject({ cost: 2, unlockedBy: ['every warrior'] });
  });

  it("doesn't reach another class, except in a double-up build with that class", () => {
    const d = makeData();
    d.items.get('bow')!.default_supply = mark;
    const bow = 'placements: [{ item: bow, x: 0, y: 0, supply: true }]';
    expect(availableSupplies(lo(d, 'placements: []')).map((s) => s.item.id)).not.toContain('bow');
    expect(codes(d, bow)).toContain('supply_locked');
    expect(codes(d, `partner_hero: gamma\n${bow}`)).toEqual(['supply_average']);
  });

  it("a class-free item can be brought by another class than the hero who unlocks it; a class item can't", () => {
    const d = makeData();
    const p = makeProfile(d, PROFILE.replace('gamma, stars: 0', 'gamma, stars: 9'));
    const got = availableSupplies(makeLoadout(d, p, 'placements: []'));
    // Beta is a warrior at 0★; Gamma, a ranger, unlocks the rock (class-free) and the bow (ranger).
    expect(got.find((s) => s.item.id === 'rock')?.unlockedBy).toEqual(['Gamma 3★']);
    expect(got.map((s) => s.item.id)).not.toContain('bow');
    expect(validateLoadout(makeLoadout(d, p, 'placements: [{ item: rock, x: 0, y: 0, supply: true }]'))).toEqual([]);
  });

  it('an item for every class is free for every hero', () => {
    const d = makeData();
    d.items.get('potion')!.default_supply = mark;
    expect(availableSupplies(lo(d, 'placements: []')).find((s) => s.item.id === 'potion')?.unlockedBy).toEqual(['every hero']);
  });

  it("can't be put on a pet's spawn", () => {
    const egg = '- { id: egg2, name: Egg2, rarity: common, kind: pet_spawn, tags: [creature], footprint: "#", value: 0, default_supply: { source: observed, verified: false, date: "2026-12-24" }, source: manual, verified: true }';
    expect(() => makeData([{ path: 'items/egg2.yaml', text: egg }])).toThrow(/can't be starting equipment/);
  });

  it('still only one of each', () => {
    const d = makeData();
    d.items.get('sword')!.default_supply = mark;
    expect(codes(d, 'placements: [{ item: sword, x: 0, y: 0, supply: true }, { item: sword, x: 1, y: 0, supply: true }]')).toEqual(['supply_duplicate']);
  });
});

describe('default starting equipment in the game data', () => {
  const { data } = loadGameDataFromDir(join(__dirname, '..', '..', 'data'));
  it('is what the owner\'s in-game screens show, at the cost shown there', () => {
    const list = [...data.items.values()].filter((i) => i.default_supply);
    expect(list.map((i) => `${i.class_restriction.join('/') || 'any'} ${data.config!.supply_cost[i.rarity]} ${i.name}`).sort()).toEqual([
      'any 2 Buckler',
      'any 2 HP Potion',
      'any 3 Friendly Dog',
      'any 3 Leather Armor',
      'ranger 2 Monocle',
      'ranger 2 Training Bow',
      'warrior 2 Smithing Stone',
      'warrior 2 Training Sword',
      'wizard 2 Beginner Magic: Energy Bolt',
      'wizard 2 Training Staff',
    ]);
  });

  // The three screens, 2026-12-24. Greyed-out items (locked: hero not owned) count, since every hero is owned here.
  const ANY_2 = ['Buckler', 'Golden Pig', 'HP Potion', 'Leather Helmet'];
  const ANY_3 = ['Combat Hammer', 'Dagger', 'Friendly Dog', 'Leather Armor', 'Spear', 'Whetstone', 'Wooden Shield'];
  const SCREENS: Record<string, { 2: string[]; 3: string[] }> = {
    fighter: { 2: ['Club', 'Smithing Stone', 'Training Sword'], 3: ['Anvil', 'Big Spike', 'Blood Demon Stone', 'Lithinum', 'Longsword', 'Red Dust', 'Throwing Axe', "Warrior's Helmet"] },
    archer: { 2: ['Adrenaline', 'Monocle', 'Poison Powder', 'Target', 'Training Bow'], 3: ['Baby Hawk', 'Bear Trap', 'Crossbow', 'Fairy Dust', 'Glowstone', "Hunter's Bow", 'Leather Boots', 'Telescope'] },
    mage: {
      2: ['Beginner Magic: Energy Bolt', 'Beginner Magic: Fire Bolt', 'Beginner Magic: Ice Beat', 'Training Staff', 'Wyrd Branch'],
      // Ignite isn't visible on the screen; it's Fire Mage's 5★ unlock on the wiki and the owner's hero screen.
      3: ['Intermediate Magic: Fireball', 'Intermediate Magic: Icicle Summon', 'Intermediate Magic: Ignite', 'Intermediate Magic: Magic Missile', 'Intermediate Magic: Spark', 'Transformation Magic: Instant Freeze', 'Wyrdwood Staff'],
    },
  };
  it.each(Object.keys(SCREENS))('with every hero, a %s gets the same cost 2 and cost 3 items as in game', (hero) => {
    const heroes = [...data.heroes.keys()].map((id) => `{ id: ${id}, stars: 9 }`).join(', ');
    const profile = makeProfile(data, `basic_stats: { hp: 1, atk: 1, initial_block: 0 }\nheroes: [${heroes}]\nactive_hero: ${hero}\n`);
    const got = availableSupplies(makeLoadout(data, profile, 'placements: []'));
    const names = (cost: number) => got.filter((s) => s.cost === cost).map((s) => s.item.name).sort();
    expect(names(2)).toEqual([...ANY_2, ...SCREENS[hero]![2]].sort());
    expect(names(3)).toEqual([...ANY_3, ...SCREENS[hero]![3]].sort());
  });
});
