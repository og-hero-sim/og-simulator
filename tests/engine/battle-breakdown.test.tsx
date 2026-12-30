// @vitest-environment jsdom
/** The battle breakdown: the engine's trace (rolls, fires, outcomes per target), luck, the tab view and the UI. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { buildBreakdown, luckOf, luckWord, normalCdf } from '../../src/engine/combat/breakdown';
import { BattleTrace, effectCategory } from '../../src/engine/combat/trace';
import type { BattleResult } from '../../src/engine/combat/types';
import { BattleBreakdown } from '../../src/ui/components/BattleBreakdown';
import { ENEMY, combatData, combatLoadout } from '../combat-fixture';

afterEach(cleanup);

const P = 'value: 1, source: manual, verified: true';
// A Mithril Shield-like armor: one 50% roll for both the reduction and the seal (roll_group).
const DATA = combatData([
  {
    path: 'items/bd.yaml',
    text: `
- { id: mshield, name: Mshield, rarity: common, tags: [armor], footprint: "#", effects: [{ trigger: before_attacked, chance_pct: 50, roll_group: shield, target: player, action: reduce_hit_damage, pct: 40 }, { trigger: before_attacked, chance_pct: 50, roll_group: shield, target: event_item, action: seal_item, duration_s: 0.6 }], ${P} }
- { id: longseal, name: Long Seal, rarity: common, tags: [armor], footprint: "#", effects: [{ trigger: before_attacked, target: event_item, action: seal_item, duration_s: 2 }], ${P} }
- { id: maybestun, name: Maybe Stun, rarity: common, tags: [weapon], footprint: "#", stats: { damage: { ratio: 1, scales_with: atk }, cooldown: 1, accuracy: 1000 }, effects: [{ trigger: on_hit, chance_pct: 40, target: enemy, action: apply_status, status: stun, stacks: 1, duration_s: 0.5 }], ${P} }
`,
  },
]);
const ATTACKER = (cooldown = 0.5) => ENEMY({ hp: '100B', attacks: [{ damage: '1K', cooldown, accuracy: 100, hits: 1, crit_chance: 0, on_hit: [] }] as never });
const NAMES = { status: (id: string) => DATA.statuses.get(id)?.name ?? id, stat: (id: string) => DATA.stats.get(id)?.name ?? id };
const fightWith = (items: string[], cooldown = 0.5, durationS = 10, seed = 3): BattleResult =>
  runBattle(combatLoadout(items, '', DATA), ATTACKER(cooldown), { durationS, seed, log: true });
const entry = (r: BattleResult, source: string, category: string) => r.trace.find((e) => e.source.startsWith(source) && e.category === category);

describe('luck', () => {
  it('is the normal CDF of Σ(outcome − mean) / √Σ variance, 0–100', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1)).toBeCloseTo(0.8413, 3);
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 3);
    const t = new BattleTrace();
    // 4 rolls at 50%: 3 came up (+1 over 2 expected), variance 4 × 0.25 = 1 → z = 1 → 84.
    for (const hit of [true, true, true, false]) t.roll('player', 'a', 'A', 'seal', 'chance', { p: 0.5, hit });
    const luck = luckOf(Object.values(t.list()[0]!.rolls) as never)!;
    expect(luck).toMatchObject({ rolls: 4, value: 3, expected: 2, z: 1, score: 84 });
    expect(luckWord(84)).toBe('Lucky');
    expect(luckWord(50)).toBe('Average');
    expect(luckWord(5)).toBe('Very unlucky');
  });

  it('is null when nothing was left to chance (100% and 0% rolls)', () => {
    const t = new BattleTrace();
    t.roll('player', 'a', 'A', 'attack', 'accuracy', { p: 1, hit: true });
    t.roll('player', 'a', 'A', 'attack', 'crit', { p: 0, hit: false });
    expect(luckOf(t.list().flatMap((e) => Object.values(e.rolls)) as never)).toBeNull();
  });

  it('counts a shared roll in each effect, but once in a total', () => {
    const t = new BattleTrace();
    t.roll('player', 'a', 'A', 'reduce_hit_damage', 'chance', { p: 0.5, hit: true });
    t.roll('player', 'a', 'A', 'seal', 'chance', { p: 0.5, hit: true, fresh: false });
    const all = t.list().flatMap((e) => Object.values(e.rolls)) as never;
    expect(luckOf(all)!.rolls).toBe(2);
    expect(luckOf(all, true)).toMatchObject({ rolls: 1, value: 1, expected: 0.5 });
  });

  it('takes value rolls ("0 ~ N more attacks") by their mean and variance', () => {
    const t = new BattleTrace();
    t.roll('player', 'a', 'A', 'attack', 'extra_hits', { value: 2, mean: 1, variance: 2 / 3 });
    expect(luckOf(Object.values(t.list()[0]!.rolls) as never)!.z).toBeCloseTo(1 / Math.sqrt(2 / 3), 6);
  });
});

describe('effect categories', () => {
  it('come from the action and what it names', () => {
    expect(effectCategory({ action: 'apply_status', status: 'poison' } as never)).toBe('status:poison');
    expect(effectCategory({ action: 'apply_status', pick: 'most_stacks_debuff' } as never)).toBe('status:picked');
    expect(effectCategory({ action: 'seal_item' } as never)).toBe('seal');
    expect(effectCategory({ action: 'add_stat_pct', stat: 'haste_pct' } as never)).toBe('stat:haste_pct');
    expect(effectCategory({ action: 'remove_status', consume: true } as never)).toBe('spent');
    expect(effectCategory({ action: 'attack' } as never)).toBe('extra_attack');
    expect(effectCategory({ action: 'some_new_action' } as never)).toBe('some_new_action');
  });
});

describe('battle trace', () => {
  it('records each chance roll of an effect, how often it came up, and what it sealed for how long', () => {
    const r = fightWith(['mshield']);
    const seal = entry(r, 'mshield', 'seal')!;
    const reduce = entry(r, 'mshield', 'reduce_hit_damage')!;
    const attacks = r.items['enemy:1']?.attacks ?? Object.values(r.items).find((i) => i.side === 'enemy')!.attacks;
    // One roll per enemy hit, shared by both effects.
    expect(seal.rolls.chance!.n).toBe(attacks);
    expect(reduce.rolls.chance!.n).toBe(attacks);
    expect(seal.rolls.chance!.value).toBe(seal.fires);
    expect(seal.rolls.chance!.expected).toBeCloseTo(attacks / 2, 9);
    expect(seal.rolls.chance!.sharedN).toBe(attacks);
    expect(reduce.rolls.chance!.sharedN).toBe(0);
    // Every seal is on the enemy's attack; 0.6 s each, except the last one cut short by the time limit.
    const targets = Object.values(seal.targets);
    expect(targets).toHaveLength(1);
    expect(targets[0]).toMatchObject({ side: 'enemy', kind: 'item', count: seal.fires });
    expect(seal.seconds).toBeGreaterThan(0);
    expect(seal.seconds).toBeLessThanOrEqual(seal.fires * 0.6 + 1e-9);
    const sealsInLog = r.log.filter((e) => /seals .* for 0\.6s/.test(e.detail ?? '')).length;
    expect(sealsInLog).toBe(seal.fires);
  });

  it('counts overlapping seal time once and cuts it at the end of the fight', () => {
    // Long Seal (2 s, every hit) and Mshield both answer the same hit: Mshield's 0.6 s adds nothing.
    const r = fightWith(['longseal', 'mshield'], 0.5, 3.01, 3);
    const long = entry(r, 'longseal', 'seal')!;
    const short = entry(r, 'mshield', 'seal');
    if (short) expect(short.seconds).toBe(0);
    // Hit at 0.5 s → sealed to 2.5 s, cooldown 0.5 s more → hit at ~3.0 s → cut at 3.01 s.
    expect(long.seconds).toBeLessThanOrEqual(3.01 - 0.5 + 1e-9);
    expect(long.seconds).toBeGreaterThanOrEqual(2);
  });

  it('credits Burn procs to whoever inflicted it, and status damage to the status', () => {
    const r = fightWith(['burner', 'sure'], 0.5, 5);
    const burn = entry(r, 'status:burn', 'status:burn')!;
    expect(burn.side).toBe('player');
    expect(burn.rolls.proc!.expected).toBeCloseTo(burn.rolls.proc!.n * 0.5, 9);
    expect(burn.damage).toBeCloseTo(r.statusDamage.burn!, 3);
    // The Burner's stacks on the enemy.
    const stacks = entry(r, 'burner', 'status:burn')!;
    expect(Object.values(stacks.targets)[0]).toMatchObject({ name: 'Dummy', kind: 'fighter' });
    expect(stacks.amount).toBe(r.items[Object.keys(r.items).find((k) => k.startsWith('burner'))!]!.statuses.burn);
  });

  it('records chance rolls for statuses with durations', () => {
    const r = fightWith(['maybestun'], 100, 5);
    const stun = entry(r, 'maybestun', 'status:stun')!;
    expect(stun.rolls.chance!.n).toBe(r.items[Object.keys(r.items).find((k) => k.startsWith('maybestun'))!]!.hits);
    expect(stun.rolls.chance!.expected).toBeCloseTo(stun.rolls.chance!.n * 0.4, 9);
    expect(stun.count).toBe(stun.fires);
    expect(stun.seconds).toBeCloseTo(stun.fires * 0.5, 9);
  });

  it('records weapon accuracy and crit rolls under Hits & crits', () => {
    const r = runBattle(combatLoadout(['true_shot'], 'crit_rate: 30', DATA), ENEMY({ hp: '100B' }), { durationS: 2, seed: 9 });
    const atk = entry(r, 'true_shot', 'attack')!;
    const rep = Object.values(r.items).find((i) => i.name === 'True Shot')!;
    expect(atk.rolls.accuracy!.n).toBe(rep.hits + rep.misses);
    expect(atk.rolls.accuracy!.value).toBe(rep.hits);
    expect(atk.rolls.crit!.value).toBe(rep.crits);
  });

  it('keeps each bag with where every item sat (enemy items carry their fight prefix)', () => {
    const r = fightWith(['mshield', 'burner'], 0.5, 1);
    const mine = r.bags.find((b) => b.side === 'player')!;
    expect(mine.rows).toHaveLength(mine.height);
    expect(mine.rows[0]).toHaveLength(mine.width);
    const shield = mine.items.find((i) => i.itemId === 'mshield')!;
    expect(r.items[shield.id]!.name).toBe('Mshield');
    expect(shield.cells).toEqual([{ x: 0, y: 0 }]);
    // A typed-in monster has no bag.
    expect(r.bags.some((b) => b.side === 'enemy')).toBe(false);
  });

  it('leaves the battle itself unchanged (same seed, same result)', () => {
    const a = fightWith(['mshield', 'burner', 'poisoner'], 0.5, 8, 21);
    const b = fightWith(['mshield', 'burner', 'poisoner'], 0.5, 8, 21);
    expect(a.player.damageDealt).toBe(b.player.damageDealt);
    expect(a.trace).toEqual(b.trace);
  });
});

describe('breakdown view', () => {
  it('has an overview, Hits & crits, and a tab per modifier, each with its luck', () => {
    const r = fightWith(['mshield', 'burner', 'poisoner'], 0.5, 10);
    const me = buildBreakdown(r, 'player', NAMES);
    const keys = me.tabs.map((t) => t.key);
    expect(keys[0]).toBe('overview');
    expect(keys).toEqual(expect.arrayContaining(['attack', 'status:burn', 'status:poison', 'seal', 'reduce_hit_damage']));
    // Statuses come before the other modifiers.
    expect(keys.indexOf('status:poison')).toBeLessThan(keys.indexOf('seal'));
    const seal = me.tabs.find((t) => t.key === 'seal')!;
    expect(seal.label).toBe('Seal');
    expect(seal.luck).not.toBeNull();
    const row = seal.rows[0]!;
    expect(row.name).toBe('Mshield');
    expect(row.targets[0]!.side).toBe('enemy');
    // Overall: the shared roll counts once.
    const all = r.trace.filter((e) => e.side === 'player').flatMap((e) => Object.values(e.rolls));
    expect(me.luck).toEqual(luckOf(all as never, true));
    // Poison damage shared out by stacks: the Poisoner applied them all.
    const poison = me.tabs.find((t) => t.key === 'status:poison')!;
    expect(poison.rows.find((x) => x.name === 'Poisoner')!.damageShare).toBeCloseTo(r.statusDamage.poison!, 3);
    // Overview: items with their reports, Poison as a row of its own, and a drill-down by tab.
    const ov = me.tabs[0]!;
    expect(ov.rows.find((x) => x.name === 'Poison')!.damage).toBeCloseTo(r.statusDamage.poison!, 3);
    expect(ov.rows.find((x) => x.name === 'Mshield')!.parts!.map((p) => p.label)).toEqual(expect.arrayContaining(['Seal', 'Damage reduction']));
  });

  it('shows the enemy their own side (its attack, no player items)', () => {
    const r = fightWith(['mshield'], 0.5, 5);
    const foe = buildBreakdown(r, 'enemy', NAMES);
    expect(foe.tabs[0]!.rows.every((x) => !x.name.startsWith('Mshield'))).toBe(true);
    expect(foe.tabs.some((t) => t.key === 'attack')).toBe(true);
  });
});

describe('BattleBreakdown', () => {
  it("marks the enemy's bag where my items sealed things, with how long", () => {
    // An Arena-style fight against a build: my Mshield seals the enemy's Sure Shot.
    const lo = combatLoadout(['mshield'], '', DATA);
    const enemyBuild = { profile: lo.profile, placements: [{ id: 'w', item: 'sure', x: 2, y: 1, rotation: 0 as const, supply: false }] };
    const r = runBattle(lo, ENEMY({ hp: '100B', name: 'Mirror', kind: 'player', build: enemyBuild } as never), { durationS: 3, seed: 5 });
    const foeBag = r.bags.find((b) => b.side === 'enemy')!;
    expect(foeBag.items[0]!.id.startsWith('enemy:')).toBe(true);
    const seal = r.trace.find((e) => e.category === 'seal' && e.side === 'player')!;
    expect(Object.keys(seal.targets)).toEqual([foeBag.items[0]!.id]);
    render(<BattleBreakdown single={r} names={NAMES} data={DATA} enemyTitle="⚔ Mirror" />);
    fireEvent.click(screen.getByRole('tab', { name: /^Seal/ }));
    const bag = screen.getByRole('img', { name: "Mirror's bag" });
    const label = bag.querySelector('.bb-label')!;
    expect(label.textContent).toMatch(/s$/);
    expect(label.getAttribute('title')).toMatch(/Sure Shot: \d+ times?/);
  });

  it('counts every time a status acted, also when items set it off', () => {
    const r = fightWith(['burner'], 0.5, 10);
    const burn = entry(r, 'status:burn', 'status:burn')!;
    // Like Belladonna's Tear: set off 3 more times than by itself.
    burn.fires += 3;
    render(<BattleBreakdown single={r} names={NAMES} data={DATA} enemyTitle="⚔ Dummy" />);
    fireEvent.click(screen.getByRole('tab', { name: /^Burn/i }));
    const own = burn.rolls.proc!.value;
    expect(burn.fires).toBe(own + 3);
    expect(screen.getByText(`${own + 3} procs`).title).toBe(`${own + 3} times: ${own} by itself, 3 set off by items and skills`);
  });

  it('switches fighters and tabs, and opens an item to see what it sealed', () => {
    const r = fightWith(['mshield', 'burner'], 0.5, 10);
    render(<BattleBreakdown single={r} names={NAMES} data={DATA} enemyTitle="⚔ Dummy" />);
    expect(within(screen.getByRole('table', { name: 'My Overview' })).getByText('Mshield')).toBeTruthy();
    expect(screen.getByLabelText('Overall luck')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /^Seal/ }));
    const table = screen.getByRole('table', { name: 'My Seal' });
    fireEvent.click(within(table).getByText('Mshield'));
    const drill = screen.getByRole('table', { name: 'What Mshield affected' });
    expect(within(drill).getByText(/Dummy attack/)).toBeTruthy();
    expect(screen.getByText(/its chance came up \d+ of \d+ times/)).toBeTruthy();
    // My bag with the shield outlined (the monster has no bag to mark).
    expect(screen.getByRole('img', { name: 'My bag' })).toBeTruthy();
    // From the overview drill-down to a tab.
    fireEvent.click(screen.getByRole('tab', { name: /^Overview/ }));
    fireEvent.click(within(screen.getByRole('table', { name: 'My Overview' })).getByText('Mshield'));
    fireEvent.click(screen.getByRole('button', { name: 'Damage reduction' }));
    expect(screen.getByRole('table', { name: 'My Damage reduction' })).toBeTruthy();
    // The enemy's tab.
    fireEvent.click(screen.getByRole('tab', { name: /⚔ Dummy/ }));
    expect(within(screen.getByRole('table', { name: '⚔ Dummy Overview' })).queryByText('Mshield')).toBeNull();
  });
});
