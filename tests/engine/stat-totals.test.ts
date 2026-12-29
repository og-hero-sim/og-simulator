/** Stats typed over to try things out (tester, 2026-12-28): the total becomes the typed number, whatever it's made of. */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeAccountStats, withStatTotals } from '../../src/engine/accountStats';
import { withTestStats } from '../../src/engine/combat/setup';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema } from '../../src/engine/model';
import { aggregateStats } from '../../src/engine/stats';

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const profile = (extra = '') =>
  loadProfile({ path: 'p', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: erwen, stars: 9 }]\nactive_hero: erwen\ngear: { weapon: { id: primal_flame, rarity: mythic, tier: 0 } }\n${extra}` }, data).profile!;
const detailed = (p: ReturnType<typeof profile>) => computeAccountStats(data, p, ['erwen']).detailed;

describe('typed-over stats', () => {
  it.each(['', 'detailed_stats: { crit_rate: 12, crit_dmg: 130 }'])('come out at the typed total (%s)', (extra) => {
    const p = profile(extra);
    const typed = { crit_rate: 80, crit_dmg: 60, item_haste: 33.3 };
    for (const id of Object.keys(typed)) expect(data.stats.has(id), id).toBe(true);
    const now = detailed(withStatTotals(data, p, ['erwen'], typed));
    expect(now).toMatchObject(typed);
    const others = (d: Record<string, number>) => Object.entries(d).filter(([k, v]) => !(k in typed) && v);
    expect(others(now)).toEqual(others(detailed(p)));
  });

  it("change the items' numbers, and nothing typed is the build itself", () => {
    const lo = buildLoadout(data, profile(), LayoutSchema.parse({ placements: [{ id: 'b', item: 'hunters_bow', x: 0, y: 0 }] }));
    expect(withTestStats(lo, {})).toBe(lo);
    const cd = (l: typeof lo) => aggregateStats(l).items.get('b')!.cooldown!;
    expect(cd(withTestStats(lo, { item_haste: 100 })).final).toBeLessThan(cd(lo).final);
  });
});
