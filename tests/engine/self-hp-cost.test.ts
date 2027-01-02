/** "Lose HP" from my own items when there isn't enough HP: a player's chapter 119 recording, 2027-01-02 (docs/combat-mechanics.md, "How sure we are"). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import type { GameData } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { ENEMY, combatLoadout } from '../combat-fixture';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
const old: GameData = { ...data, config: { ...data.config!, combat: { ...data.config!.combat, self_hp_loss_short: 'floor' } } };
const HP = 1_000_000;
const run = (items: string[], durationS: number, d = data, gear = '') => runBattle(combatLoadout(items, '', d, gear), ENEMY(), { durationS, seed: 1, log: true });
const SHIELD = 'gear: { shield: { id: infernal_shield, rarity: rare } }';

describe('a "Lose HP" there is not enough HP for', () => {
  it('takes nothing, and the Haste it buys is not gained (Berserk Potion: 15%, 20%, 25%, 30%, then 35% is too much)', () => {
    const lost = (d: GameData) => run(['berserk_potion@1,1'], 30, d).log.filter((e) => e.type === 'hp_lost').map((e) => e.amount!);
    const max = HP * 1.15;
    expect(lost(data).map((n) => Math.round((100 * n) / max))).toEqual([15, 20, 25, 30]);
    expect(lost(old).length).toBeGreaterThan(4);
    // A weapon on its dot attacks less often than with the Haste of every activation.
    const hits = (d: GameData) => run(['berserk_potion@1,1', 'training_sword@2,1'], 60, d).items.training_sword1!.activations;
    expect(hits(data)).toBeLessThan(hits(old));
  });

  it('gives no Block either (Infernal Shield: 50%, then 5% every 5s while there is more than 5%)', () => {
    const r = run(['infernal_shield@0,0'], 80, data, SHIELD);
    expect(r.log.filter((e) => e.type === 'hp_lost')).toHaveLength(1 + 9);
    expect(r.player.hp / r.player.maxHp).toBeCloseTo(0.05);
    expect(r.player.block / r.player.maxHp).toBeCloseTo(1 + 9 * 0.1);
  });

  it('is paid again once there is enough HP', () => {
    const r = run(['infernal_shield@0,0', 'hp_potion@3,0'], 120, data, SHIELD);
    expect(r.log.filter((e) => e.type === 'hp_lost').length).toBeGreaterThan(10);
  });
});
