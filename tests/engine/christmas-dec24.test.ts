/** Christmas skins and Banshee's Hairpin, from the owner's in-game screens and answers (2026-12-24). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateLoadout } from '../../src/engine/validate';
import { runBattle } from '../../src/engine/combat/battle';
import { carriedCounterSources } from '../../src/engine/combat/skillSources';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { type Loadout, buildLoadout } from '../../src/engine/loadout';
import { ItemEffectSchema, LayoutSchema, ProfileSchema } from '../../src/engine/model';
import { shopItemsFor } from '../../src/engine/optimizer/arrange';
import { readBuild, writeBuild } from '../../src/engine/saves';
import { ENEMY, combatData, combatLoadout } from '../combat-fixture';

const real = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const P = 'rarity: common, value: 1, tags: [tool], footprint: "#", source: manual, verified: true';
const DELAY = '{ trigger: passive, target: player, action: delay_hp_loss, status: bleed, pct: 80, duration_s: 3, heal_clears_pct: 200 }';
const CAP = '{ trigger: passive, target: player, action: cap_healing, pct: 30 }';
const test = combatData([
  {
    path: 'items/bleed.yaml',
    text: `
- { id: delayer, name: Delayer, effects: [${DELAY}], ${P} }
- { id: capper, name: Capper, effects: [${CAP}], ${P} }
- { id: healer2, name: Healer, effects: [{ trigger: timer, at_s: 11, target: player, action: heal, value: { ratio: 0.1, scales_with: hp } }], ${P} }
- { id: thaw, name: Thaw, effects: [{ trigger: timer, interval_s: 1, target: enemy, action: remove_status, status: freeze, count: 25 }], ${P} }
- { id: grower, name: Grower, rarity: common, value: 1, tags: [weapon], footprint: "#o", stats: { damage: { ratio: 1, scales_with: atk }, cooldown: 3.5, accuracy: 1000 }, effects: [{ trigger: on_status_removed, watch: dots, params: { statuses: [freeze] }, every: 25, target: self_item, action: add_stat_pct, stat: atk_dmg_pct, amount: 200 }], source: manual, verified: true }
`,
  },
]);
/** One enemy hit for `damage` at 10 s; the battle ends `after` seconds past 9 s. HP 1M. */
const once = (items: string[], damage: string, after: number, block = '') =>
  runBattle(combatLoadout([...items, ...(block ? [block] : [])], '', test), ENEMY({ attacks: [{ damage, cooldown: 10, accuracy: 1000, hits: 1, crit_chance: 0 }], traits: ['short_time_limit'] }), { durationS: 9 + after, log: true });

describe('Bleed: part of a hit comes 3 seconds later', () => {
  it('loses 20% now, 80% after 3 s; 1 stack is 1% of max HP', () => {
    const early = once(['delayer'], '500K', 1.5);
    expect(early.player.hp).toBe(900_000);
    expect(early.player.statuses.bleed).toBeCloseTo(40);
    expect(once(['delayer'], '500K', 3.8).player.hp).toBe(900_000);
    const late = once(['delayer'], '500K', 4.5);
    expect(late.player.hp).toBeCloseTo(500_000);
    expect(late.player.statuses.bleed ?? 0).toBe(0);
  });

  it('a hit bigger than my HP kills only when the Bleed lands', () => {
    expect(once(['delayer'], '1.5M', 3.5).player.hp).toBe(700_000);
    const r = once(['delayer'], '1.5M', 6);
    expect(r).toMatchObject({ winner: 'enemy', reason: 'death' });
    expect(r.duration).toBeCloseTo(13);
  });

  it('Block counts when the hit lands, not again for the Bleed', () => {
    // Shield: 500K Block. 600K hit: 100K reaches HP, 20K now and 80K later.
    expect(once(['delayer'], '600K', 1.5, 'shield').player.hp).toBe(980_000);
    expect(once(['delayer'], '600K', 5, 'shield').player.hp).toBeCloseTo(900_000);
  });

  it('a heal takes a multiple of what it healed off the Bleed', () => {
    // 100K healed at 11 s fills HP from 900K to 1M: 200K of the 400K Bleed goes.
    expect(once(['delayer', 'healer2'], '500K', 2.5).player.statuses.bleed).toBeCloseTo(20);
    expect(once(['delayer', 'healer2'], '500K', 5).player.hp).toBeCloseTo(800_000);
  });

  it('the part of a heal that is wasted counts too', () => {
    // HP is 900K, far above the 30% cap: nothing is recovered, but the 100K heal still takes 200K of the 400K Bleed.
    const r = once(['delayer', 'capper', 'healer2'], '500K', 2.5);
    expect(r.player.hp).toBe(900_000);
    expect(r.player.statuses.bleed).toBeCloseTo(20);
  });

  it('my own Lose HP is delayed too', () => {
    const r = runBattle(combatLoadout(['delayer', 'halfstone'], '', test), ENEMY(), { durationS: 0.5, log: true });
    expect(r.player.hp).toBe(900_000);
    expect(r.player.statuses.bleed).toBeCloseTo(40);
  });
});

describe('healing cap', () => {
  it("can't heal above 30% of max HP", () => {
    expect(once(['capper', 'healer2'], '500K', 3).player.hp).toBe(500_000);
    expect(once(['capper', 'healer2'], '750K', 3).player.hp).toBe(300_000);
    expect(once(['capper', 'healer2'], '950K', 3).player.hp).toBe(150_000);
  });
});

describe('When [dot] Item removes 25 Freeze', () => {
  const run = (items: string[]) =>
    runBattle(combatLoadout(items, '', test), ENEMY({ starting_statuses: [{ status: 'freeze', stacks: 60 }] }), { durationS: 3.6, log: true }).log.find((e) => e.type === 'damage' && e.side === 'player')!.amount;
  it('raises the damage for each 25 its synergy item removed, not another item', () => {
    // 60 Freeze: 25 at 1 s, 25 at 2 s, 10 at 3 s = 2 times.
    expect(run(['grower@0,0', 'thaw@1,0'])).toBe(500_000);
    expect(run(['grower@0,0', 'thaw@3,0'])).toBe(100_000);
  });
});

/** A real-data build with one skin at `stars`. */
const build = (hero: string, skin: string | null, stars: number, item: string | null, extra = '') =>
  buildLoadout(
    real,
    ProfileSchema.parse({ basic_stats: { hp: '1M', atk: '100K', initial_block: 0 }, heroes: [{ id: hero, stars: 0 }], active_hero: hero, ...(skin ? { skins: [{ id: skin, stars }], equipped_skins: [skin], skin_quests_done: [skin] } : {}) }),
    LayoutSchema.parse({ placements: item ? [{ id: 'a', item, x: 2, y: 2, rotation: 0 }] : [], ...(extra ? { carried_counters: { scream: extra } } : {}) }),
  );

describe('Holy Night Wolf Darkan', () => {
  it('takes 1.5x to 4x the heal off the Bleed, by stars', () => {
    const s = real.skins.get('darkan_holy_night_wolf')!;
    const at = (n: number) => s.effects.filter((e) => e.action === 'delay_hp_loss' && (e.min_stars ?? 0) <= n && (e.max_stars ?? 9) >= n);
    expect([0, 1, 2, 3, 4, 5].map((n) => at(n).map((e) => e.heal_clears_pct))).toEqual([[150], [200], [250], [300], [350], [400]]);
  });
  it('works in a battle', () => {
    const lo = build('darkan', 'darkan_holy_night_wolf', 0, null);
    const r = runBattle(lo, ENEMY({ attacks: [{ damage: '500K', cooldown: 1, accuracy: 1000, hits: 1, crit_chance: 0 }] }), { durationS: 1.5, log: true });
    expect(r.player.hp).toBe(900_000);
    expect(r.warnings.filter((w) => /Night That Never/.test(w))).toEqual([]);
  });
});

describe('Cozy Reindeer Cecilia and Mr. Chubby Snowman', () => {
  const amount = (lo: Loadout) => {
    const r = runBattle(lo, ENEMY({ hp: '900B' }), { durationS: 0.1, log: true });
    expect(r.enemy.statuses.freeze).toBe(30);
    return r;
  };
  it('is 2x2 with a slot diagonally above each top tile', () => {
    const d = real.items.get('mr_chubby_snowman')!;
    expect(d.shape).toHaveLength(4);
    const minX = Math.min(...d.shape!.map((c) => c.x));
    const minY = Math.min(...d.shape!.map((c) => c.y));
    expect(d.dots!.map((c) => [c.x - minX, c.y - minY]).sort()).toEqual([[-1, -1], [2, -1]]);
  });
  it('freezes at the start; stars raise what removing Freeze adds', async () => {
    const { buildPlayer } = await import('../../src/engine/combat/setup');
    const gain = (stars: number | null) =>
      buildPlayer(build('cecilia', stars === null ? null : 'cecilia_cozy_reindeer', stars ?? 0, 'mr_chubby_snowman')).player.items[0]!.effects.find((e) => e.effect.trigger === 'on_status_removed')!.effect.amount;
    expect([null, 0, 1, 2, 3, 4, 5].map(gain)).toEqual([200, 200, 300, 400, 500, 600, 800]);
    expect(real.items.get('mr_chubby_snowman')!.effects.find((e) => e.trigger === 'on_status_removed')!.amount).toBe(200);
    amount(build('cecilia', 'cecilia_cozy_reindeer', 0, 'mr_chubby_snowman'));
  });
  it('warns without the skin, and Optimize never adds it', () => {
    const codes = (lo: Loadout) => validateLoadout(lo).map((i) => i.code);
    expect(codes(build('cecilia', null, 0, 'mr_chubby_snowman'))).toContain('skin_exclusive');
    const lo = build('cecilia', 'cecilia_cozy_reindeer', 0, 'mr_chubby_snowman');
    expect(codes(lo)).not.toContain('skin_exclusive');
    expect(shopItemsFor(real, lo).some((i) => i.id === 'mr_chubby_snowman')).toBe(false);
    expect(shopItemsFor(real, lo).some((i) => i.id === 'mr_snowman')).toBe(true);
  });
});

describe("Banshee's Hairpin: Echo", () => {
  const withBow = (stars: number | null, scream = '') => {
    const profile = ProfileSchema.parse({ basic_stats: { hp: '1M', atk: '100K', initial_block: 0 }, heroes: [{ id: 'erwen', stars: 0 }], active_hero: 'erwen', gear: { weapon: { id: 'deathrattle', rarity: 'mythic', tier: 0 } }, ...(stars === null ? {} : { artifacts: [{ id: 'deathrattle', stars }] }) });
    return buildLoadout(real, profile, LayoutSchema.parse({ placements: [{ id: 'bow', item: 'deathrattle', x: 2, y: 2, rotation: 0 }], ...(scream ? { carried_counters: { scream } } : {}) }));
  };
  const start = (lo: Loadout) => runBattle(lo, ENEMY({ hp: '900B' }), { durationS: 0.1, log: true }).log.filter((e) => e.detail?.includes('from last round')).map((e) => e.detail);
  it('starts with 30% of last round\'s Scream, 60% from 4★', () => {
    expect(start(withBow(0, '1M'))).toEqual([expect.stringContaining('starts with 300000 scream')]);
    expect(start(withBow(3, '1M'))).toEqual([expect.stringContaining('300000')]);
    expect(start(withBow(4, '1M'))).toEqual([expect.stringContaining('600000')]);
    expect(start(withBow(4))).toEqual([]);
    expect(start(withBow(null, '1M'))).toEqual([]);
  });
  it('the build asks for the Scream only while the artifact is owned', () => {
    expect(carriedCounterSources(withBow(0)).map((c) => c.status)).toEqual(['scream']);
    expect(carriedCounterSources(withBow(null))).toEqual([]);
  });
  it('is kept in the build file', () => {
    const text = writeBuild(LayoutSchema.parse({ name: 'x', placements: [], carried_counters: { scream: '1.2M' } }));
    expect(readBuild(text).layout.carried_counters).toEqual({ scream: '1.2M' });
    expect(writeBuild(LayoutSchema.parse({ name: 'x', placements: [] }))).not.toMatch(/carried_counters/);
  });
});

it('the new actions are checked', () => {
  const ok = (e: object) => ItemEffectSchema.safeParse({ target: 'player', ...e }).success;
  expect(ok({ trigger: 'passive', action: 'delay_hp_loss', status: 'bleed', pct: 80, duration_s: 3 })).toBe(true);
  expect(ok({ trigger: 'passive', action: 'delay_hp_loss', status: 'bleed', pct: 80 })).toBe(false);
  expect(ok({ trigger: 'on_hit', action: 'cap_healing', pct: 30 })).toBe(false);
});

describe('extra triggers of a status (Spine of Hatred 4★)', () => {
  const E = (e: string) => `{ trigger: battle_start, target: player, action: apply_status, status: spike, stacks: 5 }, ${e}`;
  const item = (id: string, effects: string) =>
    ({ path: `items/${id}.yaml`, text: `- { id: ${id}, name: ${id}, rarity: common, value: 1, tags: [tool], footprint: "#", stats: { cooldown: 1 }, effects: [${effects}], source: manual, verified: true }` });
  const data = combatData([
    item('booster', '{ trigger: passive, target: player, action: add_player_stat, player_stat: spike_extra_triggers, amount: 1 }'),
    item('twice', E('{ trigger: on_activation, target: player, action: trigger_status, status: spike, count: 2 }')),
    item('ringlike', E('{ trigger: on_activation, target: player, action: trigger_status, status: spike, count: 2, no_extra_triggers: true }')),
  ]);
  const triggers = (items: string[]) =>
    runBattle(combatLoadout(items, '', data), ENEMY({ hp: '900B' }), { durationS: 1.5, log: true }).log.filter((e) => /spike activates/.test(e.detail ?? '')).length;
  it('adds one trigger to every item that triggers Spike, except effects marked no_extra_triggers', () => {
    expect(triggers(['twice'])).toBe(2);
    expect(triggers(['twice', 'booster'])).toBe(3);
    expect(triggers(['ringlike', 'booster'])).toBe(2);
  });
});

describe("rules the owner answered on 2026-12-24", () => {
  it('Summer Vacation Lua fits any Ranger', () => {
    expect(real.skins.get('lua_summer_vacation')!.available).toEqual({ classes: ['ranger'] });
  });
  it("Raven's dodge order is flagged as unconfirmed in the battle", () => {
    const r = runBattle(build('raven', null, 0, null), ENEMY(), { durationS: 0.1, log: true });
    expect(r.warnings.some((w) => /only dodges when nothing else saved you/.test(w))).toBe(true);
  });
  it('two heroes with starting equipment get the average Supply warning', () => {
    const lo = (partner: string | undefined) =>
      buildLoadout(
        real,
        ProfileSchema.parse({ basic_stats: { hp: '1M', atk: '100K', initial_block: 0 }, heroes: [{ id: 'raven', stars: 0 }, { id: 'lua', stars: 0 }], active_hero: 'raven' }),
        LayoutSchema.parse({ hero: 'raven', ...(partner ? { partner_hero: partner } : {}), placements: [{ id: 'a', item: 'hp_potion', x: 2, y: 2, rotation: 0, supply: true }] }),
      );
    const flagged = (p?: string) => validateLoadout(lo(p)).some((i) => i.code === 'supply_average');
    expect([flagged(), flagged('lua')]).toEqual([false, true]);
  });
});

describe("the owner's item screens (2026-12-24)", () => {
  it('Millennium Dragon hits for 0.1x ATK for every 5 Burn or Freeze removed from the enemy', () => {
    const r = runBattle(build('cecilia', null, 0, 'millennium_dragon'), ENEMY({ hp: '900B', starting_statuses: [{ status: 'freeze', stacks: 10 }] }), { durationS: 20, log: true });
    const extra = r.log.filter((e) => e.type === 'damage' && e.side === 'player' && Math.abs(e.amount! - 10_000) < 1);
    expect(extra).toHaveLength(2); // the 10 Freeze its first hit consumes
  });
  it('only Massive Hammer uses the Anvil up, and the Anvil lists every recipe it is part of', () => {
    const anvil = real.items.get('anvil')!;
    expect(anvil.used_up_by).toEqual(['massive_hammer']);
    const uses = [...real.items.values()].filter((i) => i.components.includes('anvil')).map((i) => i.id);
    expect([...anvil.merges_into].sort()).toEqual(uses.sort());
    expect(real.items.get('plate_helmet')!.components).toEqual(['leather_helmet', 'anvil']);
  });
});

describe("the owner's gear screens (2026-12-24)", () => {
  const shield = (rarity: string) =>
    buildLoadout(
      real,
      ProfileSchema.parse({ basic_stats: { hp: '1M', atk: '100K', initial_block: 0 }, heroes: [{ id: 'bjorn', stars: 0 }], active_hero: 'bjorn', gear: { shield: { id: 'wooden_shield_gear', rarity, tier: 0 } } }),
      LayoutSchema.parse({ placements: [{ id: 's', item: 'wooden_shield_gear', x: 0, y: 0, rotation: 0 }] }),
    );
  it('Wooden Shield at Mythic: 15% less DMG taken below 30% HP', () => {
    const second = (rarity: string) =>
      runBattle(shield(rarity), ENEMY({ hp: '900B', attacks: [{ damage: '750K', cooldown: 1, accuracy: 1000, hits: 1, crit_chance: 0 }] }), { durationS: 2.1, log: true }).log.filter((e) => e.type === 'damage' && e.side === 'enemy')[1]!.amount!;
    expect(second('mythic') / second('legendary')).toBeCloseTo(0.85);
  });
  it("Wooden Shield's own heal doesn't stop its Regen and its damage reduction", () => {
    const r = runBattle(shield('mythic'), ENEMY({ hp: '900B', attacks: [{ damage: '750K', cooldown: 1, accuracy: 1000, hits: 1, crit_chance: 0 }] }), { durationS: 1.1, log: true });
    expect(r.player.hp).toBe(450_000);
    expect(r.player.statuses.regen).toBe(10);
  });
  it('Divine Protection is a buff no removal or steal takes (owner, 2026-12-30: "I dont think buff removal can remove protection stacks")', () => {
    // The dummy starts with 40 Divine Protection, or 40 of a buff that can go; two removals of 6 by 2.5 s.
    const left = (status: string) => {
      const data = combatData([{ path: 'items/strip.yaml', text: `
- { id: strip, name: Strip, effects: [{ trigger: battle_start, target: enemy, action: apply_status, status: ${status}, stacks: 40 }, { trigger: timer, interval_s: 1, target: enemy, action: remove_status, count: 6 }], ${P} }
` }]);
      const statuses = new Map(data.statuses).set('divine_grace', real.statuses.get('divine_grace')!).set('focus', real.statuses.get('focus')!);
      return runBattle(combatLoadout(['strip'], '', { ...data, statuses }), ENEMY({}), { durationS: 2.5 }).enemy.statuses[status];
    };
    expect(left('focus')).toBe(28);
    expect(left('divine_grace')).toBe(40);
  });
  it('Divine Protection keeps its old id, so saves still read', () => {
    expect(real.statuses.get('divine_grace')!.name).toBe('Divine Protection');
  });
});

it("the account's own 50% Crit Rate isn't in the Blood Moon Familiar", () => {
  expect(real.items.get('blood_moon_familiar')!.stats!.crit_chance ?? 0).toBe(0);
});

/** The owner, 2026-12-25: "Spike rings mythic is talking about any spike activation including the passive damage when we get hit. So literally any time the enemy takes spike damage". */
describe('Ring of Chaotic Spikes at Mythic: 50% for one more activation whenever the enemy takes Spike damage', () => {
  const item = (id: string, effects: string, stats = '') =>
    ({ path: `items/${id}.yaml`, text: `- { id: ${id}, name: ${id}, rarity: common, value: 1, tags: [tool], footprint: "#", ${stats} effects: [${effects}], source: manual, verified: true }` });
  const spike = '{ trigger: battle_start, target: player, action: apply_status, status: spike, stacks: 5 }';
  // The ring's Mythic line, always rolling yes.
  const more = '{ trigger: on_status_damage, params: { status: spike }, chance_pct: 100, copies_add_chance: true, target: player, action: trigger_status, status: spike, count: 1, no_extra_triggers: true }';
  const data = combatData([
    item('five_spikes', spike),
    item('activator', '{ trigger: on_activation, target: player, action: trigger_status, status: spike }', 'stats: { cooldown: 1 },'),
    item('again', more),
    item('half', more.replace('chance_pct: 100', 'chance_pct: 50')),
    item('crits', '{ trigger: passive, target: player, action: add_player_stat, player_stat: spike_crit_rate, amount: 100 }, { trigger: passive, target: player, action: add_player_stat, player_stat: spike_crit_repeat, amount: 1 }'),
    item('on_spike_block', '{ trigger: on_status_damage, params: { status: spike }, target: player, action: gain_block, value: { ratio: 0.001, scales_with: hp } }'),
  ]);
  const damage = (items: string[], attacks: { damage: string; cooldown: number; accuracy: number; hits: number; crit_chance: number }[] = [], durationS = 1.5) =>
    runBattle(combatLoadout(items, '', data), ENEMY({ hp: '900B', attacks }), { durationS, log: true });
  const hits = (r: ReturnType<typeof damage>) => r.log.filter((e) => e.type === 'damage' && e.side === 'player').length;

  it('counts an activation by another item, and the extra one rolls no more', () => {
    expect(hits(damage(['five_spikes', 'activator']))).toBe(1);
    expect(hits(damage(['five_spikes', 'activator', 'again']))).toBe(2);
  });
  /** The owner, 2026-12-25: "it becomes a perfect 100%", confirmed in game with a player who has two rings. */
  it('two rings add up to 100%: one sure extra activation, without a warning', () => {
    const run = (items: string[]) => damage(['five_spikes', 'activator', ...items], [], 40.5);
    const plain = hits(run([]));
    const one = run(['half@4,0']);
    const two = run(['half@4,0', 'half@5,0']);
    expect(plain).toBe(40);
    expect(hits(one)).toBeGreaterThan(48);
    expect(hits(one)).toBeLessThan(72);
    expect(hits(two)).toBe(80);
    expect(two.warnings.filter((w) => /Assumption/.test(w))).toEqual([]);
  });
  it('both hits of a doubled Spike crit get the chance', () => {
    expect(hits(damage(['five_spikes', 'activator', 'crits']))).toBe(2);
    // Each of the 2 hits sets off one more activation, itself a doubled crit.
    expect(hits(damage(['five_spikes', 'activator', 'crits', 'again']))).toBe(6);
  });
  it('counts the passive damage when I get hit', () => {
    const enemy = [{ damage: '1', cooldown: 1, accuracy: 1000, hits: 1, crit_chance: 0 }];
    const plain = hits(damage(['five_spikes'], enemy, 40.5));
    const ring = damage(['five_spikes', 'again'], enemy, 40.5);
    const activated = ring.log.filter((e) => /again.*spike activates/.test(e.detail ?? '')).length;
    expect(plain).toBeGreaterThan(5);
    expect(activated).toBeGreaterThan(5);
    expect(hits(ring)).toBe(activated * 2);
  });
  it('other effects still see the extra Spike damage', () => {
    expect(damage(['five_spikes', 'activator', 'on_spike_block']).player.block).toBe(1000);
    expect(damage(['five_spikes', 'activator', 'on_spike_block', 'again']).player.block).toBe(2000);
  });
  it('the ring in the data does that at Mythic, without a warning', () => {
    const extra = real.gear.get('ring_of_chaotic_spikes')!.effects.filter((e) => e.gear_min_rarity === 'mythic');
    expect(extra).toHaveLength(1);
    expect(extra[0]).toMatchObject({ trigger: 'on_status_damage', params: { status: 'spike' }, chance_pct: 50, copies_add_chance: true, action: 'trigger_status', status: 'spike', count: 1, no_extra_triggers: true });
    expect(extra[0]!.assumption).toBeUndefined();
  });
});
