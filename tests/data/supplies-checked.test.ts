/** Starting equipment (supplies) checked against the game's hero screens (the owner's screenshots, 2026-12-13). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { HeroSchema } from '../../src/engine/model/heroes';

const res = loadGameDataFromDir(join(__dirname, '..', '..', 'data'));
const d = res.data;

describe('hero supplies checked in game', () => {
  it('Lua unlocks Glowstone at 0★ (the wiki said Fairy Dust), and the wiki value stays in corrections', () => {
    const lua = d.heroes.get('lua')!;
    expect(lua.supplies.map((s) => [s.stars, s.item])).toEqual([
      [0, 'glowstone'],
      [1, 'fairy_blessing'],
      [3, 'fairy'],
      [5, 'fairy_bow'],
      [7, 'fairy_forest_twig'],
    ]);
    expect(lua.corrections).toContainEqual({ field: 'supplies.0.item', wiki: 'fairy_dust', source: 'observed', verified: true });
    expect(d.heroes.get('acrobat')!.supplies.find((s) => s.stars === 3)!.item).toBe('fairy_dust');
  });

  it('marks every hero as checked in game', () => {
    const checked = [...d.heroes.values()].filter((h) => h.supplies_checked?.verified).map((h) => h.id);
    expect(checked).toHaveLength(d.heroes.size);
    for (const id of checked) expect(d.heroes.get(id)!.supplies_checked!.source).toBe('observed');
  });

  it('every checked supply list names real items and follows the rarity star pattern', () => {
    const pattern = d.config!.heroes.supply_unlock_stars;
    for (const h of d.heroes.values()) {
      if (!h.supplies_checked) continue;
      for (const s of h.supplies) expect(d.items.has(s.item), `${h.id}: ${s.item}`).toBe(true);
      expect(h.supplies.map((s) => s.stars)).toEqual(pattern[h.rarity]);
    }
  });

  it('supplies_checked needs a source, verified and a date', () => {
    const base = { id: 'x', name: 'X', class: 'ranger', rarity: 'rare', base_supply_ability: 5, source: 'manual', verified: true };
    expect(HeroSchema.safeParse({ ...base, supplies_checked: { source: 'observed', verified: true, date: '2026-12-13' } }).success).toBe(true);
    expect(HeroSchema.safeParse({ ...base, supplies_checked: { source: 'observed', verified: true } }).success).toBe(false);
  });
});
