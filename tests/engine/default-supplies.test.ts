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
    expect(codes(d, `partner_hero: gamma\n${bow}`)).toEqual([]);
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
  it('is one training weapon per class, each costing 2', () => {
    const list = [...data.items.values()].filter((i) => i.default_supply);
    expect(list.map((i) => [i.name, i.class_restriction, data.config!.supply_cost[i.rarity]])).toEqual([
      ['Training Sword', ['warrior'], 2],
      ['Training Bow', ['ranger'], 2],
      ['Training Staff', ['wizard'], 2],
    ]);
  });
});
