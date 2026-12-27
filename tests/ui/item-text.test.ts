/** "What it does" shows whole sentences (user, 2026-12-12: "and fully Heal HP." was a row of its own). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { joinSentences } from '../../src/ui/components/ItemDrawer';

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const rows = (id: string) => {
  const d = data.items.get(id) ?? data.gear.get(id)!;
  return joinSentences(d.effects.map((e) => ({ text: e.text ?? '', targets: [] as string[] }))).map((r) => r.text);
};

describe('item effect sentences', () => {
  it('joins the parts of one sentence', () => {
    // Celestial Shield at legendary, as the item card lists it (its mythic-only line left out).
    const shield = joinSentences(
      ['When HP is below or equal to 1%: Become Invincible for 4s (Activates once per battle)', 'and fully Heal HP.', 'While Invincible, all items gain 35% Haste.'].map((text) => ({ text, targets: [] as string[] })),
    ).map((r) => r.text);
    expect(shield).toEqual(['When HP is below or equal to 1%: Become Invincible for 4s (Activates once per battle) and fully Heal HP.', 'While Invincible, all items gain 35% Haste.']);
    expect(rows('hourglass')[0]).toBe('Every 3.5s: Cleanse 5 Burn and Freeze from the enemy, increase [dot] Weapon DMG by 0.1x ATK for each type of Cleansed debuff.');
    expect(rows('bloodletting_sword')[0]).toMatch(/Lose 0\.15x Max HP, gain 0\.30x Block, and gain 4 Vamp\./);
  });
  it('a part repeated word for word is shown once', () => {
    const t = rows('transformation_magic_instant_freeze').join(' ');
    expect(t.match(/consume 25 Freeze to Stun for 0\.5s\./g)).toHaveLength(1);
  });
  it('no row repeats what an earlier row already says (Hourglass showed its Cleanse twice)', () => {
    expect(rows('hourglass')).toHaveLength(1);
    const bad: string[] = [];
    for (const d of [...data.items.values(), ...data.gear.values()]) {
      const r = rows(d.id);
      r.forEach((t, i) => r.slice(0, i).some((p) => p.includes(t.replace(/,$/, ''))) && bad.push(`${d.id}: ${t}`));
    }
    expect(bad).toEqual([]);
  });
  it('no item or gear has a row starting in lower case', () => {
    const bad: string[] = [];
    for (const d of [...data.items.values(), ...data.gear.values()]) for (const t of rows(d.id)) if (/^[a-z]/.test(t)) bad.push(`${d.id}: ${t}`);
    expect(bad).toEqual([]);
  });
});
