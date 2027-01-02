/** What the battle animations are made from: the battle recorded tick by tick, and what each log entry says about itself. */
import { describe, expect, it } from 'vitest';
import { type BattleOptions, runBattle } from '../../src/engine/combat/battle';
import { DATA_, ENEMY, combatLoadout } from '../combat-fixture';

const fight = (items: string[], opts: Partial<BattleOptions> = {}, enemy = ENEMY(), extra = '') => runBattle(combatLoadout(items, '', DATA_, extra), enemy, { log: true, seed: 3, durationS: 6, ...opts });
const HITS_BACK = ENEMY({ attacks: [{ name: 'Claw', damage: '10K', cooldown: 1, accuracy: 1000, hits: 1, crit_chance: 0 }] as never });

describe('recording a battle', () => {
  it('changes nothing in the battle', () => {
    const items = ['staff@0,0', 'bolt@1,0', 'burner@3,0', 'stunner@4,0', 'poisoner@5,0'];
    const { frames, ...recorded } = fight(items, { frames: true }, HITS_BACK);
    const plain = fight(items, {}, HITS_BACK);
    expect(frames!.length).toBeGreaterThan(100);
    expect(plain.frames).toBeUndefined();
    expect(JSON.stringify(recorded)).toBe(JSON.stringify(plain));
  });

  it('has the start, every tick and the end, with HP and statuses as they were', () => {
    const r = fight(['poisoner@0,0', 'blade@1,0'], { frames: true }, HITS_BACK);
    const frames = r.frames!;
    expect(frames[0]!.t).toBe(0);
    expect(frames[0]!.enemy.statuses.poison).toBe(10);
    expect(frames.every((f, i) => i === 0 || (f.t > frames[i - 1]!.t && f.events >= frames[i - 1]!.events))).toBe(true);
    const last = frames.at(-1)!;
    expect(last.t).toBeCloseTo(r.duration, 5);
    expect(last.events).toBe(r.log.length);
    expect([last.player.hp, last.enemy.hp]).toEqual([r.player.hp, r.enemy.hp]);
    // Every entry a frame counts had happened by then.
    for (const f of frames) if (f.events) expect(r.log[f.events - 1]!.t).toBeLessThanOrEqual(f.t + 1e-9);
  });

  it("shows how far each item's cooldown has come", () => {
    const frames = fight(['blade@0,0', 'plate@1,0'], { frames: true }).frames!;
    const at = (t: number) => frames.find((f) => f.t >= t - 1e-9)!.player.charge;
    expect(at(1)[0]).toBeCloseTo(0.5, 1);
    expect(at(1.9)[0]).toBeGreaterThan(0.9);
    expect(at(2.2)[0]).toBeLessThan(0.2);
    // No cooldown, nothing to show.
    expect(at(1)[1]).toBe(-1);
  });

  it('has the numbers of each item at every moment: cooldown, haste, damage, accuracy and crit (tester, 2027-01-01)', () => {
    const r = fight(['blade@0,0', 'plate@1,0', 'burner@3,0'], { frames: true });
    const [blade, plate] = r.frames![5]!.player.numbers;
    expect(blade!.cooldown).toBeCloseTo(2, 5);
    expect(plate).toMatchObject({ cooldown: null, damage: null, accuracy: null, critChancePct: null });
    // What it says is what the hit does (a hit that isn't a crit, on an enemy that takes nothing off).
    const i = r.log.findIndex((e) => e.type === 'damage' && e.source === 'blade0');
    const before = r.frames!.filter((f) => f.events <= i).at(-1)!.player.numbers[0]!;
    expect(r.log[i]!.crit ?? false).toBe(false);
    expect(before.damage! / r.log[i]!.amount!).toBeCloseTo(1, 3);
    // Nothing changed: the same object, so a long recording stays small.
    expect(r.frames![6]!.player.numbers).toBe(r.frames![5]!.player.numbers);
  });
});

describe('what the log says', () => {
  it('which item set another off; nothing for its own cooldown', () => {
    const { log } = fight(['staff@0,0', 'bolt@1,0', 'looper@4,0']);
    const casts = log.filter((e) => e.type === 'activation' && e.source === 'bolt1');
    expect(casts.length).toBeGreaterThan(0);
    expect(new Set(casts.map((e) => e.by))).toEqual(new Set(['staff0']));
    expect(log.filter((e) => e.type === 'attack' && e.source === 'staff0').map((e) => e.by)).not.toContain('staff0');
    const dog = fight(['dog@0,0', 'blade@1,0']).log.filter((e) => e.type === 'attack' && e.source === 'dog0');
    expect(dog.length).toBeGreaterThan(0);
    expect(new Set(dog.map((e) => e.by))).toEqual(new Set(['dog0']));
  });

  it('which status was given or did the damage, and who was sealed', () => {
    const { log } = fight(['burner@0,0', 'poisoner@1,0', 'sealer@2,0'], {}, HITS_BACK);
    expect(log.find((e) => e.type === 'status' && e.source === 'burner0')).toMatchObject({ status: 'burn', target: 'enemy' });
    expect(log.some((e) => e.type === 'damage' && e.status === 'poison' && e.target === 'enemy')).toBe(true);
    expect(log.find((e) => e.source === 'sealer2' && e.item)).toMatchObject({ item: 'enemy:1', side: 'player' });
  });

  it('what an egg turned into', () => {
    const { log } = fight(['egg@0,0']);
    expect(log.filter((e) => e.becomes).map((e) => [e.source, e.becomes])).toEqual([['egg0', 'bug']]);
  });
});
