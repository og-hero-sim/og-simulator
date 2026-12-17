/** One-click fixes on the checks, and Fix all (tester's Discord suggestion, user 2026-12-14). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { footprintOf } from '../../src/engine/bag';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout, nextGearDef } from '../../src/engine/loadout';
import { LayoutSchema, type Profile } from '../../src/engine/model';
import { availableSupplies, validateLoadout } from '../../src/engine/validate';
import { type FixContext, fixAll, fixesFor } from '../../src/ui/state/issueFixes';
import { type UiLayout, withIds } from '../../src/ui/state/layoutOps';

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const profileOf = (text: string) => loadProfile({ path: 'p.yaml', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\n${text}` }, data).profile!;
const layoutOf = (placements: object[]) => withIds(LayoutSchema.parse({ placements }));

function ctxOf(profile: Profile, l: UiLayout): FixContext {
  const loadout = buildLoadout(data, profile, l);
  return {
    loadout,
    rebuild: (x) => buildLoadout(data, profile, x).layout,
    footprint: (id) => {
      const d = data.gear.has(id) ? nextGearDef(loadout, id) : data.items.get(id);
      return d ? footprintOf(d) : null;
    },
    supplyIds: new Set(availableSupplies(loadout).map((s) => s.item.id)),
  };
}
const issuesOf = (profile: Profile, l: UiLayout) => validateLoadout(buildLoadout(data, profile, l));

describe('fixes on the checks', () => {
  const erwen = profileOf('heroes: [{ id: erwen, stars: 9 }]\nactive_hero: erwen\n');

  it('an overlap: move to a free spot or to storage (two ways, so the player picks)', () => {
    const l = layoutOf([
      { id: 'a', item: 'rock', x: 0, y: 0 },
      { id: 'b', item: 'rock', x: 0, y: 0 },
    ]);
    const overlap = issuesOf(erwen, l).find((i) => i.code === 'overlap')!;
    const fixes = fixesFor(overlap, ctxOf(erwen, l));
    expect(fixes.map((f) => f.label)).toEqual(['Move to a free spot', 'Move to storage']);
    const moved = fixes[0]!.layout!(l);
    expect(issuesOf(erwen, moved).some((i) => i.code === 'overlap')).toBe(false);
    expect(moved.placements.map((p) => p.id).sort()).toEqual(['a', 'b']);
    const stored = fixes[1]!.layout!(l);
    expect(stored.placements.map((p) => p.id)).toEqual(['a']);
    expect(stored.storage!.map((p) => p.id)).toEqual(['b']);
  });

  it('gear equipped but not in the bag: one fix, Place it', () => {
    const p = profileOf('heroes: [{ id: erwen, stars: 9 }]\nactive_hero: erwen\ngear:\n  weapon: { id: spiral_spear, rarity: common, tier: 0 }\n');
    const l = layoutOf([]);
    const issue = issuesOf(p, l).find((i) => i.code === 'gear_not_placed')!;
    expect(issue.ref).toBe('spiral_spear');
    const fixes = fixesFor(issue, ctxOf(p, l));
    expect(fixes.map((f) => f.label)).toEqual(['Place it']);
    const after = fixes[0]!.layout!(l);
    expect(after.placements.map((x) => x.item)).toEqual(['spiral_spear']);
    expect(issuesOf(p, after).some((i) => i.code === 'gear_not_placed')).toBe(false);
  });

  it("another hero's exclusive bought in the shop: move it to starting equipment, or remove it", () => {
    const p = profileOf('heroes: [{ id: raven, stars: 9 }, { id: erwen, stars: 9 }]\nactive_hero: raven\n');
    const l = layoutOf([{ id: 's', item: 'spirit_stone', x: 0, y: 0 }]);
    const issue = issuesOf(p, l).find((i) => i.code === 'hero_exclusive_shop')!;
    const fixes = fixesFor(issue, ctxOf(p, l));
    expect(fixes.map((f) => f.label)).toEqual(['Move to starting equipment', 'Remove']);
    expect(fixes[0]!.layout!(l).placements[0]!.supply).toBe(true);
    expect(fixes[1]!.layout!(l).placements).toEqual([]);
  });

  it('skins: a quest not met can be counted as on or the skin unequipped; a skin not owned is unequipped', () => {
    const p = profileOf('heroes: [{ id: lua, stars: 9 }]\nactive_hero: lua\nskins: [{ id: rose_eternal_red_moon, stars: 1 }]\nequipped_skins: [rose_eternal_red_moon, trixie_dream_eater]\n');
    const l = layoutOf([]);
    const issues = issuesOf(p, l);
    const quest = issues.find((i) => i.ref === 'rose_eternal_red_moon' && i.code.startsWith('skin_quest'));
    const notOwned = issues.find((i) => i.code === 'skin_not_owned')!;
    expect(notOwned.ref).toBe('trixie_dream_eater');
    const unequip = fixesFor(notOwned, ctxOf(p, l));
    expect(unequip.map((f) => f.label)).toEqual(['Unequip the skin']);
    const q = structuredClone(p);
    unequip[0]!.profile!(q);
    expect(q.equipped_skins).toEqual(['rose_eternal_red_moon']);
    if (quest) {
      const fixes = fixesFor(quest, ctxOf(p, l));
      expect(fixes).toHaveLength(2);
      expect(fixes[1]!.label).toBe('Unequip the skin');
    }
  });

  it('a check only the player can settle (too much starting equipment) has no fix', () => {
    expect(fixesFor({ level: 'error', code: 'supply_capacity', message: '' }, ctxOf(erwen, layoutOf([])))).toEqual([]);
  });
});

describe('Fix all', () => {
  it('applies every check with one fix and leaves the ones with several for the player', () => {
    const p = profileOf('heroes: [{ id: erwen, stars: 9 }]\nactive_hero: erwen\ngear:\n  weapon: { id: spiral_spear, rarity: common, tier: 0 }\n  shield: { id: wooden_shield_gear, rarity: common, tier: 0 }\n');
    const l = layoutOf([
      { id: 'a', item: 'rock', x: 7, y: 5 },
      { id: 'b', item: 'rock', x: 7, y: 5 },
    ]);
    const issues = issuesOf(p, l);
    const r = fixAll(issues, ctxOf(p, l));
    expect(r.applied).toBe(2); // the two gear pieces
    expect(r.choices).toBe(1); // the overlap: free spot or storage
    const after = r.layout!(l);
    const codes = issuesOf(p, after).map((i) => i.code);
    expect(codes).not.toContain('gear_not_placed');
    expect(codes).toContain('overlap');
    // Placed one after the other: the two pieces don't land on the same cells.
    expect(after.placements.filter((x) => x.item === 'spiral_spear' || x.item === 'wooden_shield_gear')).toHaveLength(2);
    expect(issuesOf(p, after).filter((i) => i.code === 'overlap')).toHaveLength(1);
  });
});
