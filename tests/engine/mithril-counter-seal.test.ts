/**
 * Mithril Shield against Blizzard, as a recording shows it (2027-01-01, 14 Blizzards that hit): Blizzard seals 3 items and
 * inflicts its Freeze when it hits. If Mithril Shield's roll comes up, that Blizzard is Sealed first, so the hit does neither.
 * A miss and a hit on an Invincible enemy do neither either. Before that the owner said (2026-12-31): "make sure it gets counter
 * sealed by mithril shield right after it hits".
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import type { BattleEvent } from '../../src/engine/combat/types';
import { resolveEnemies } from '../../src/engine/combat/montecarlo';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { playerEnemy } from '../../src/ui/components/BattlePanel';
import { combatLoadout, combatProfile } from '../combat-fixture';

const SHIELDS = [0, 1, 2, 3, 4, 5].map((x) => ({ id: `shield${x}`, item: 'mithril_shield', x, y: 1, rotation: 0 as const, supply: false }));

/** The real items, with Mithril Shield's chance set to always (100) or never (0). Two Training Staffs cast the same Blizzard together at 4s. */
function firstVolley(chance: number, shields: number, itemAccuracy = 85) {
  const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
  for (const e of data.items.get('mithril_shield')!.effects!) if (e.trigger === 'before_attacked') e.chance_pct = chance;
  data.items.get('ultimate_magic_blizzard')!.stats!.accuracy = itemAccuracy;
  const me = combatLoadout(['ultimate_magic_blizzard@0,1', 'training_staff@0,2', 'training_staff@1,1'], 'accuracy: 100, crit_rate: 0', data);
  const enemy = playerEnemy('Foe', { profile: combatProfile('', data), placements: SHIELDS.slice(0, shields) });
  const { log } = runBattle(me, resolveEnemies(data, { mode: 'arena', enemy }), { mode: 'arena', log: true, seed: 1 });
  const events = log.filter((e) => e.t > 0 && e.t < 5);
  const mine = events.filter((e) => e.source?.startsWith('ultimate_magic_blizzard'));
  const times = (type: BattleEvent['type'], detail = /./) => mine.filter((e) => e.type === type && detail.test(e.detail!)).map((e) => e.t);
  return {
    started: times('attack'),
    hits: times('hit'),
    misses: times('miss'),
    seals: times('status', / seals .+ for 1\.8s/),
    freeze: times('status', /freeze on/),
    counters: events.filter((e) => e.side === 'enemy' && /seals Ultimate Magic: Blizzard for 0\.6s/.test(e.detail ?? '')).length,
  };
}

describe('Mithril Shield and Blizzard', () => {
  it('Blizzard seals 3 items and inflicts Freeze when it hits, 0.4s after it was set off', () => {
    const r = firstVolley(0, 6);
    expect(r.started).toEqual([4, 4]);
    expect(r.hits).toEqual([4.4, 4.42]);
    expect(r.seals).toEqual([4.4, 4.4, 4.4, 4.42, 4.42, 4.42]);
    expect(r.freeze).toEqual([4.4, 4.42]);
    expect(r.counters).toBe(0);
  });

  it('a Blizzard that Mithril Shield answers still deals its damage, but seals nothing and inflicts no Freeze', () => {
    const r = firstVolley(100, 1);
    expect(r.counters).toBeGreaterThan(0);
    // The second one was in the air already when the first was answered: it lands too, and does nothing else.
    expect(r.hits).toEqual([4.4, 4.42]);
    expect(r.seals).toEqual([]);
    expect(r.freeze).toEqual([]);
  });

  it('a miss seals nothing and inflicts no Freeze', () => {
    const r = firstVolley(0, 6, -1000); // the lowest chance to hit there is: with this seed the first hits and the second misses
    expect(r.hits).toEqual([4.4]);
    expect(r.misses).toEqual([4.42]);
    expect(r.seals).toEqual([4.4, 4.4, 4.4]);
    expect(r.freeze).toEqual([4.4]);
  });
});
