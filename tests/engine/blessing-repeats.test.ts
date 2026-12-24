/** Common and class blessings can be taken several times; a unique blessing only once (user, 2026-11-24). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeAccountStats } from '../../src/engine/accountStats';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema, ProfileSchema } from '../../src/engine/model';
import { validateLoadout } from '../../src/engine/validate';

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const profile = (equipped: { id: string; rarity: string; value: number }[]) =>
  ProfileSchema.parse({ basic_stats: { hp: '1M', atk: '100K', initial_block: 0 }, heroes: [{ id: 'erwen', stars: 9, blessings: { level: 9, equipped } }], active_hero: 'erwen' });
const issues = (p: ReturnType<typeof profile>) => validateLoadout(buildLoadout(data, p, LayoutSchema.parse({ placements: [] }))).filter((i) => i.code === 'blessing_duplicate');

describe('repeated blessings', () => {
  it('two Item Haste blessings are allowed and both count', () => {
    const p = profile([
      { id: 'item_haste', rarity: 'epic', value: 5 },
      { id: 'item_haste', rarity: 'epic', value: 6 },
    ]);
    expect(issues(p)).toEqual([]);
    const a = computeAccountStats(data, p, 'erwen');
    expect(a.parts.filter((x) => x.label === 'Blessing: Item Haste').map((x) => x.amount)).toEqual([5, 6]);
  });

  it('a unique blessing twice is still an error', () => {
    const unique = [...data.blessings.values()].find((b) => b.kind === 'unique' && b.hero === 'erwen' && b.stat)!;
    const r = Object.keys(unique.values)[0]!;
    const v = unique.values[r as keyof typeof unique.values]!;
    const value = 'value' in v ? v.value : v.min;
    const p = profile([
      { id: unique.id, rarity: r, value },
      { id: unique.id, rarity: r, value },
    ]);
    expect(issues(p).map((i) => i.message)).toEqual([`Erwen has ${unique.name} more than once (at most one of each unique blessing).`]);
  });
});
