/**
 * Rules worked out from the owner's recordings of a chapter 160 Boss Rush, 2026-12-27 (two fights).
 *
 * These numbers are readings, not facts. If one of these tests fails because a NEWER in-game recording or card says
 * something else, the newer evidence wins: change the number and this test, tell the owner about the conflict, and
 * update "How sure we are" in docs/combat-mechanics.md. Don't put the old number back only because this test wants it.
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { ENEMY, combatData, combatLoadout } from '../combat-fixture';

const real = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const P = 'value: 1, source: manual, verified: true';
const chainSpell = (id: string, footprint: string) =>
  `- { id: ${id}, name: ${id}, rarity: common, tags: [tool, spell], footprint: "${footprint}", effects: [{ trigger: on_activation, uses_dots: true, target: items_under_dots, filter: { tags_any: [spell] }, action: activate_item }], ${P} }`;
const data = combatData([
  {
    path: 'items/measured.yaml',
    text: `
${chainSpell('rain', '#o')}
${chainSpell('rain_back', 'o#')}
- { id: tool_spell, name: tool_spell, rarity: common, tags: [tool, spell], footprint: "#", effects: [{ trigger: on_activation, target: player, action: gain_block, value: { ratio: 0.01, scales_with: hp } }], ${P} }
- { id: two_casts, name: two_casts, rarity: common, tags: [weapon, spell], footprint: "#", stats: { damage: { ratio: 1, scales_with: atk }, cooldown: 2.5, cast_s: 0.4, activated_cast_s: 0.2, accuracy: 1000 }, ${P} }
- { id: stun_once, name: stun_once, rarity: common, tags: [tool], footprint: "#", effects: [{ trigger: timer, at_s: 1, target: enemy, action: apply_status, status: stun, stacks: 1, duration_s: 3 }], ${P} }
- { id: stun_crit, name: stun_crit, rarity: common, tags: [weapon, spell], footprint: "#", stats: { damage: { ratio: 1, scales_with: atk }, cooldown: 2, cast_s: 0.4, activated_cast_s: 0.2, accuracy: 1000, random_extra_hits: 2 }, effects: [{ trigger: on_stun, watch: any, target: self_item, action: activate_item, always_crit: true }], ${P} }
`,
  },
]);
const fight = (items: string[], durationS: number, seed = 1) =>
  runBattle(combatLoadout(items, 'crit_rate: 0', data), ENEMY({ traits: ['short_time_limit'], attacks: [], hp: '100B' }), { durationS, log: true, seed });
type Log = ReturnType<typeof fight>['log'];
const at = (log: Log, type: string, id: string) => log.filter((e) => e.type === type && e.source === id).map((e) => Math.round(e.t * 100) / 100);

describe('measured timings (settings in data/config.yaml)', () => {
  it('hats repeat a tool spell 0.2 s apart (one fight: 9+ gaps of 0.20-0.22 s)', () => {
    expect(data.config!.timing.recast_seconds).toBe(0.2); // how it works: recast.test.ts
  });

  it('a spell set off by another spell comes 0.2 s later (one fight, a rough reading)', () => {
    const { timing } = data.config!;
    expect(timing.spell_chain_seconds).toBe(0.2);
    const items = ['staff@0,0', 'rain@1,0', 'tool_spell@2,0'];
    expect(at(fight(items, 2.5).log, 'activation', 'rain1')).toEqual([2]);
    expect(at(fight(items, 2.5).log, 'activation', 'tool_spell2')).toEqual([2.2]);
    timing.spell_chain_seconds = 0;
    const before = at(fight(items, 2.5).log, 'activation', 'tool_spell2');
    timing.spell_chain_seconds = 0.2;
    expect(before).toEqual([2]);
  });

  it('two spells that point at each other don\'t loop: "it cannot activate itself" (Heavy Rain\'s card)', () => {
    const { combat } = data.config!;
    const items = ['staff@0,0', 'rain@1,0', 'rain_back@2,0'];
    const r = fight(items, 3.9);
    expect(at(r.log, 'activation', 'rain1')).toEqual([2]);
    expect(at(r.log, 'activation', 'rain_back2')).toEqual([2.2]);
    combat.spell_chain_returns = true;
    const loop = at(fight(items, 3.1).log, 'activation', 'rain1');
    combat.spell_chain_returns = false;
    expect(loop).toEqual([2, 2.4, 2.8]);
  });

  it("a spell can have another cast time when a staff sets it off than on its own cooldown (Thunder Dragon: 0.2 s and 0.4 s)", () => {
    const { cast_s, activated_cast_s } = real.items.get('thunder_dragon')!.stats;
    expect([cast_s, activated_cast_s]).toEqual([0.4, 0.2]);
    expect(at(fight(['staff@0,0', 'two_casts@1,0'], 3).log, 'hit', 'two_casts1')).toEqual([2.2, 2.9]);
  });
});

describe('on the cards', () => {
  it('Instant Freeze: 3 Freeze, then 25 Freeze for a 0.5 s Stun', () => {
    const e = real.items.get('transformation_magic_instant_freeze')!.effects;
    expect(e.map((x) => [x.action, x.status, x.stacks ?? x.count, x.duration_s])).toEqual([
      ['apply_status', 'freeze', 3, undefined],
      ['apply_status', 'stun', 1, 0.5],
      ['remove_status', 'freeze', 25, undefined],
    ]);
  });

  it('Thunder Dragon on a Stun: one extra attack that crits, 0.4 s later; its other hits on a stunned enemy don\'t have to', () => {
    const dragon = real.items.get('thunder_dragon')!;
    expect(dragon.stats.auto_crit_when).toBeUndefined();
    expect(dragon.effects.filter((e) => e.trigger === 'on_stun').map((e) => [e.action, e.amount, e.always_crit])).toEqual([['add_stat_pct', 7, undefined], ['activate_item', undefined, true]]);
    let more = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const hits = fight(['stun_once@0,0', 'stun_crit@1,0'], 3, seed).log.filter((e) => e.type === 'hit' && e.source === 'stun_crit1');
      const extra = hits.filter((e) => e.t < 2);
      expect(extra[0]!.t).toBeCloseTo(1.4, 6);
      expect(extra.every((e) => e.crit)).toBe(true); // its "0 ~ 2 more" too
      more += extra.length - 1;
      expect(hits.filter((e) => e.t >= 2.4).some((e) => e.crit)).toBe(false); // its own attack, enemy still stunned
    }
    expect(more).toBeGreaterThan(0);
  });

  it("Maestro's text doesn't ask for a Creature", () => {
    expect(real.items.get('maestro')!.effect_text).not.toMatch(/only activate/);
  });
});

describe('Shadow Hunter, Dagger and Friendly Dog (four raid recordings and one chapter recording, read 2026-12-28)', () => {
  // `steady` hits at 1, 2, 3 … s; `refunder` has a 10 s cooldown and gets 70% back per hit.
  const refunds = combatData([
    {
      path: 'items/refunds.yaml',
      text: `
- { id: steady, name: steady, rarity: common, tags: [weapon], footprint: "#", stats: { damage: { ratio: 1, scales_with: atk }, cooldown: 1, accuracy: 1000 }, ${P} }
- { id: refunder, name: refunder, rarity: common, tags: [weapon], footprint: "o#", stats: { damage: { ratio: 1, scales_with: atk }, cooldown: 10, accuracy: 1000 }, effects: [{ trigger: on_weapon_hit, watch: dots, target: self_item, action: refund_cooldown, pct: 70 }], ${P} }
`,
    },
  ]);
  const attacksAt = () => at(runBattle(combatLoadout(['steady@0,0', 'refunder@1,0'], 'crit_rate: 0', refunds), ENEMY({ traits: ['short_time_limit'], attacks: [], hp: '100B' }), { durationS: 5.5, log: true, seed: 1 }).log, 'attack', 'refunder1');

  it('what a refund gives past a full cooldown counts for the next one', () => {
    expect(real.config!.combat.refund_carries_over).toBe(true);
    // 0.8 at 1 s, 1.6 at 2 s (attacks, 0.6 left), 1.4 at 3 s (0.4 left), 1.2 at 4 s (0.2 left), 1.0 at 5 s.
    expect(attacksAt().map(Math.round)).toEqual([2, 3, 4, 5]);
  });

  it('the setting can go back to losing it', () => {
    const { combat } = refunds.config!;
    combat.refund_carries_over = false;
    const got = attacksAt().map(Math.round);
    combat.refund_carries_over = true;
    expect(got).toEqual([2, 4]);
  });

  it('Friendly Dog lands 0.4 s after it starts, on its own cooldown and when a hit sets it off', () => {
    const dog = real.items.get('friendly_dog')!;
    expect([dog.stats.cast_s, dog.stats.activated_cast_s]).toEqual([0.4, undefined]);
  });

  // `volley` attacks once a second with 4 hits; `pup` only attacks when it's set off, `glove` blocks on the same roll.
  const chances = combatData([
    {
      path: 'items/chances.yaml',
      text: `
- { id: volley, name: volley, rarity: common, tags: [weapon], footprint: "#", stats: { damage: { ratio: 1, scales_with: atk }, cooldown: 1, accuracy: 1000, hits: 4 }, ${P} }
- { id: pup, name: pup, rarity: common, tags: [weapon], footprint: "o#", stats: { damage: { ratio: 1, scales_with: atk }, cooldown: 1000, accuracy: 1000 }, effects: [{ trigger: on_weapon_hit, watch: dots, chance_pct: 50, target: self_item, action: attack }], ${P} }
- { id: glove, name: glove, rarity: common, tags: [tool], footprint: "o#", effects: [{ trigger: on_weapon_hit, watch: dots, chance_pct: 50, target: player, action: gain_block, value: { ratio: 0.01, scales_with: hp } }], ${P} }
`,
    },
  ]);
  /** How often `item` was set off in each second (one attack of 4 hits). */
  const setOff = (item: string, type: string) => {
    const log = runBattle(combatLoadout(['volley@0,0', `${item}@1,0`], 'crit_rate: 0', chances), ENEMY({ traits: ['short_time_limit'], attacks: [], hp: '100B' }), { durationS: 14.5, log: true, seed: 1 }).log;
    const n = Array.from({ length: 14 }, () => 0);
    for (const e of log) if (e.type === type && e.source === `${item}1`) n[Math.floor(e.t + 1e-6) - 1]!++;
    return n;
  };

  it('"On Weapon Hit: 50% chance to Attack" rolls once per attack, not for each of its hits (Friendly Dog: 12 hits on 46)', () => {
    expect(real.config!.combat.chance_to_attack_rolls).toBe('per_attack');
    const n = setOff('pup', 'attack');
    expect(Math.max(...n)).toBe(1);
    expect(n).toContain(0);
  });

  it('other chances on a weapon hit still roll for every hit (Gloves of Plague)', () => {
    expect(Math.max(...setOff('glove', 'block'))).toBeGreaterThan(1);
  });

  it('the setting can go back to a roll for every hit', () => {
    const { combat } = chances.config!;
    combat.chance_to_attack_rolls = 'per_hit';
    const n = setOff('pup', 'attack');
    combat.chance_to_attack_rolls = 'per_attack';
    expect(Math.max(...n)).toBeGreaterThan(1);
  });
});

describe('Meow Missile (a raid without a hat and a chapter fight with one, read 2026-12-28)', () => {
  // The real spell's numbers and effect, but it never misses, so the times are easy to read.
  const { stats, effects } = real.items.get('meow_missile')!;
  const missiles = combatData([
    {
      path: 'items/missile.yaml',
      text: `- { id: missile, name: missile, rarity: common, tags: [weapon, spell], footprint: "#", stats: ${JSON.stringify({ ...stats, accuracy: 1000 })}, effects: ${JSON.stringify(effects)}, ${P} }`,
    },
  ]);
  /** Its hits after the staff's first attack (2 s; the next one is at 4 s). */
  const hits = (seed: number) =>
    at(runBattle(combatLoadout(['staff@0,0', 'missile@1,0'], 'crit_rate: 0', missiles), ENEMY({ traits: ['short_time_limit'], attacks: [], hp: '100B' }), { durationS: 3.9, log: true, seed }).log, 'hit', 'missile1');
  const fights = Array.from({ length: 40 }, (_, i) => hits(i + 1));

  it('lands 0.24 s after the staff that sets it off, not together with it', () => {
    expect([stats.cast_s, stats.hit_spacing_s]).toEqual([0.24, 0.2]);
    expect(new Set(fights.map((h) => h[0]))).toEqual(new Set([2.24]));
  });

  it('a repeat can repeat again without a hat, each 0.24 s after the hit before', () => {
    expect(fights.some((h) => h.length === 1)).toBe(true);
    const long = fights.filter((h) => h.length >= 3);
    expect(long.length).toBeGreaterThan(0);
    for (const h of long) expect(h.slice(0, 3)).toEqual([2.24, 2.48, 2.72]);
  });
});
