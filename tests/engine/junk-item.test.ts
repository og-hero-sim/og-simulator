/** Junk (user, 2026-12-12): a 1x1 monster filler item that does nothing; it can be Sealed. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { runBattle } from '../../src/engine/combat/battle';
import { ENEMY, combatData, combatLoadout } from '../combat-fixture';

const all = parse(readFileSync(join(__dirname, '..', '..', 'data', 'items.yaml'), 'utf8')) as Record<string, unknown>[];
const junk = all.find((i) => i.id === 'junk')!;

describe('Junk', () => {
  it('is a 1x1 monster item with no stats or effects', () => {
    expect(junk).toMatchObject({ name: 'Junk', footprint: '#', enemy_item: true, effects: [] });
    expect(junk.stats).toBeUndefined();
  });

  it('can be Sealed (a Seal can land on it) and does nothing in battle', () => {
    const SEALER = `- { id: junk_sealer, name: Junk Sealer, rarity: common, tags: [armor], footprint: "#", effects: [{ trigger: battle_start, target: all_items, filter: { tags_none: [armor] }, action: seal_item, duration_s: 2 }], value: 1, source: manual, verified: true }`;
    const d = combatData([{ path: 'items/junk-test.yaml', text: `${stringify([junk])}\n${SEALER}\n` }]);
    const enemy = ENEMY({ attacks: [], traits: ['short_time_limit'] });
    const r = runBattle(combatLoadout(['junk@0,0', 'junk_sealer@2,0'], '', d), enemy, { log: true, durationS: 5 });
    expect(r.log.some((e) => e.type === 'status' && /seals Junk for 2s/.test(e.detail ?? ''))).toBe(true);
    expect(r.log.some((e) => e.type === 'note' && e.source === 'junk0' && /Seal ends/.test(e.detail ?? ''))).toBe(true);
    // Nothing but the Seal: Junk never acts.
    expect(r.log.filter((e) => e.source === 'junk0' && e.type !== 'note')).toEqual([]);
  });
});
