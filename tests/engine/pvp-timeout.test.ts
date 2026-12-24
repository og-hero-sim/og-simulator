/**
 * PvP timeouts (user, 2026-11-24): first the higher remaining HP %; if equal, the higher Block as a ratio of max HP.
 * In every PvP fight (the Arena, and a chapter fight against a player), not only the Arena.
 */
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { DATA_, ENEMY, combatLoadout } from '../combat-fixture';

const quiet = { attacks: [], traits: ['short_time_limit'] };

describe('PvP timeouts', () => {
  it('the checks are configurable: HP %, then Block / max HP', () => {
    expect(DATA_.config!.pvp.timeout_checks).toEqual(['hp_pct', 'block_ratio']);
  });

  it('equal HP %: the higher Block for its max HP wins (Arena)', () => {
    // Nobody hits: both at 100% HP. My Shield gives 0.5x HP of Block; the enemy has none.
    const mine = runBattle(combatLoadout(['shield']), ENEMY({ hp: '1M', ...quiet }), { mode: 'arena', log: true });
    expect(mine.reason).toBe('timeout');
    expect(mine.winner).toBe('player');
    expect(mine.log.find((e) => e.type === 'timeout')!.detail).toMatch(/more Block for its max HP/);
    // The enemy's Block is 5x its max HP (both ×20 in PvP): more than my 0.5x.
    const theirs = runBattle(combatLoadout(['shield']), ENEMY({ hp: '1M', block: '5M', ...quiet }), { mode: 'arena' });
    expect(theirs.winner).toBe('enemy');
  });

  it('HP % first: more HP % left wins', () => {
    // I hit the enemy (Sure Shot) and it never hits back: it has less HP % left.
    const r = runBattle(combatLoadout(['sure']), ENEMY({ hp: '100B', ...quiet }), { mode: 'arena', log: true });
    expect(r.winner).toBe('player');
    expect(r.log.find((e) => e.type === 'timeout')!.detail).toMatch(/more HP % left/);
  });

  it('a chapter fight against a player is PvP too: the timeout goes by HP % (not to the enemy)', () => {
    const r = runBattle(combatLoadout(['sure']), ENEMY({ hp: '100B', kind: 'player', ...quiet }), { mode: 'stage', durationS: 3 });
    expect(r.reason).toBe('timeout');
    expect(r.winner).toBe('player');
    // Against a monster the enemy still wins a timeout.
    const m = runBattle(combatLoadout(['sure']), ENEMY({ hp: '100B', kind: 'monster', ...quiet }), { mode: 'stage', durationS: 3 });
    expect(m.winner).toBe('enemy');
  });

  it('all equal: settled like a mutual kill (config combat.mutual_kill_winner)', () => {
    const r = runBattle(combatLoadout([]), ENEMY({ hp: '1M', ...quiet }), { mode: 'arena', log: true, seed: 3 });
    expect(r.log.find((e) => e.type === 'timeout')!.detail).toMatch(/HP % and Block equal/);
  });
});
