// @vitest-environment jsdom
/** The battle animations (owner, 2026-12-31: "battle animations as an optional toggle so I can get a better understanding of a battle"). */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BattleEvent, BattleFrame, FrameSide } from '../../src/engine/combat/types';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema } from '../../src/engine/model';
import { assetUrl, heroPose } from '../../src/ui/assets';
import { BattlePanel } from '../../src/ui/components/BattlePanel';
import { getSettings, reloadSettings, setSettings } from '../../src/ui/settings';
import { beatAt, beatsOf, formsAt, frameAt, momentAt, nextAct, nextMoment, runAt, stripOf, tracks } from '../../src/ui/state/replay';

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const SIDE: FrameSide = { hp: 100, maxHp: 100, block: 0, berserk: 0, statuses: {}, items: [], charge: [], numbers: [], sealed: [] };
const ev = (t: number, type: BattleEvent['type'], more: Partial<BattleEvent> = {}): BattleEvent => ({ t, type, side: 'player', ...more });
/** One frame per 0.1 s, counting the log entries so far. */
const film = (log: BattleEvent[], end: number, over: (t: number) => Partial<BattleFrame> = () => ({})): BattleFrame[] =>
  Array.from({ length: Math.round(end * 10) + 1 }, (_, i) => ({ t: i / 10, fight: 0, events: log.filter((e) => e.t <= i / 10 + 1e-9).length, player: SIDE, enemy: SIDE, ...over(i / 10) }));

describe('one moment of a battle', () => {
  const log = [
    ev(1, 'attack', { source: 'bow' }),
    ev(1, 'damage', { source: 'bow', target: 'enemy', amount: 30 }),
    ev(1, 'damage', { source: 'bow2', target: 'enemy', amount: 20, crit: true }),
    ev(2, 'status', { source: 'ring', target: 'enemy', status: 'poison', amount: 3 }),
    ev(2, 'activation', { source: 'bolt', by: 'staff' }),
    ev(2, 'status', { side: 'enemy', source: 'shield', item: 'bow' }),
    ev(3, 'miss', { side: 'enemy', source: 'claw' }),
    ev(3, 'note', { source: 'egg', becomes: 'bug' }),
  ];
  const frames = film(log, 4);
  const at = (t: number) => momentAt({ log, frames }, frameAt(frames, t), 0.4, t, (id) => id.replace(/\d/, ''));

  it('finds the tick, and steps to the ones where something happened', () => {
    expect(frames[frameAt(frames, 1.05)]!.t).toBe(1);
    expect([1, 2, 3].map((t) => frames[nextMoment(frames, frameAt(frames, t - 0.5), 1)]!.t)).toEqual([1, 2, 3]);
    expect(frames[nextMoment(frames, frameAt(frames, 2), -1)]!.t).toBe(1);
    expect(nextMoment(frames, 0, -1)).toBe(0);
    expect(nextMoment(frames, frameAt(frames, 3), 1)).toBe(frames.length - 1);
  });

  it('knows when an item acts next, and that it may not any more', () => {
    const frames = film(log, 5);
    expect(nextAct({ log, frames }, 0, 'bow')).toBe(1);
    expect(nextAct({ log, frames }, 0, 'nothing')).toBeNull();
    expect(nextAct({ log, frames }, frames.length - 1, 'bow')).toBeNull();
  });

  it('adds up the damage of copies of one item, on the one who took it', () => {
    const m = at(1);
    expect(m.pops.enemy).toMatchObject([{ kind: 'damage', amount: 50, crit: true }]);
    expect(m.pops.player).toEqual([]);
    expect([m.attacked.player, m.hurt.enemy, m.hurt.player]).toEqual([0, 0, undefined]);
    expect(m.streaks.map((s) => [s.kind, s.from, s.to])).toEqual([['hit', 'bow', { fighter: 'enemy' }], ['hit', 'bow2', { fighter: 'enemy' }]]);
  });

  it('shows the stacks on the item, who set it off and who was sealed', () => {
    const m = at(2);
    expect(m.itemPops).toMatchObject([{ item: 'ring', status: 'poison', amount: 3 }]);
    expect(m.streaks.map((s) => [s.kind, s.from, s.to])).toEqual([['activate', 'staff', { item: 'bolt' }], ['seal', 'shield', { item: 'bow' }]]);
  });

  it('a miss shows over the one it missed, and everything is gone after its time', () => {
    expect(at(3).pops.player).toMatchObject([{ kind: 'miss' }]);
    expect(at(3.9).pops.player).toEqual([]);
    expect(at(1.9).acted.size).toBe(0);
  });

  it('knows what an egg is by now', () => {
    expect(formsAt(log, 7).size).toBe(0);
    expect(formsAt(log, 8).get('egg')).toBe('bug');
  });

  it('runs four columns side by side: my attack, my defence, theirs, each with its sums (owner: "4 total synchronized running lists")', () => {
    const more = [
      ...log.slice(0, 7),
      ev(3, 'block', { source: 'broom', amount: 40 }),
      ev(3.02, 'heal', { side: 'enemy', source: 'steak', amount: 7 }),
      ev(3.5, 'damage', { source: 'poison', status: 'poison', target: 'enemy', amount: 9 }),
    ];
    const beats = beatsOf(more, (id) => id.replace(/\d/, ''));
    expect(beats.map((b) => [b.t, b.lanes.map((l) => l.map((n) => [n.kind, n.source, n.amount, n.times]))])).toEqual([
      // Copies of one item are one note.
      [1, [[['hit', 'bow', 50, 2]], [], [], []]],
      [2, [[], [], [], [['seal', 'shield', 0, 1]]]],
      // The same moment is the same line in every column.
      [3, [[], [['block', 'broom', 40, 1]], [['miss', 'claw', 0, 1]], [['heal', 'steak', 7, 1]]]],
      [3.5, [[['dot', undefined, 9, 1]], [], [], []]],
    ]);
    expect(beats[0]!.lanes[0]![0]!.crits).toBe(1);
    expect(beats.at(-1)!.tally).toMatchObject([{ hits: 2, misses: 0, damage: 59 }, { block: 40, heal: 0 }, { hits: 0, misses: 1, damage: 0 }, { heal: 7 }]);
    expect(beats[0]!.tally[1]).toMatchObject({ block: 0 });
  });

  it('each line is on the mark when it happens, and lines never overlap', () => {
    const beats = beatsOf([1, 1.1, 1.2, 3].map((t) => ev(t, 'miss', { source: 'bow' })));
    const heights = [30, 60, 30, 30];
    const strip = stripOf(beats, heights, 60);
    for (let i = 1; i < 4; i++) expect(strip[i]! - strip[i - 1]!).toBeGreaterThanOrEqual((heights[i]! + heights[i - 1]!) / 2);
    beats.forEach((b, i) => expect(runAt(beats, strip, b.t, 60)).toBeCloseTo(strip[i]!, 6));
    expect([0.5, 1, 1.15, 9].map((t) => beatAt(beats, t))).toEqual([-1, 0, 1, 3]);
    expect(runAt(beats, strip, 0, 60)).toBeLessThan(strip[0]!);
  });

  it('the timeline has the HP, the Stuns and the start of Berserk', () => {
    const [me, foe] = tracks(film([], 4, (t) => ({ player: { ...SIDE, hp: t >= 2 ? 40 : 100, statuses: (t >= 1 && t < 2 ? { stun: 1 } : {}) as Record<string, number> }, enemy: { ...SIDE, berserk: t >= 3 ? 1 : 0 } })), (s) => s === 'stun');
    // A sudden loss is a step.
    expect(me!.hp.filter(([t]) => t === 2)).toEqual([[2, 100], [2, 40]]);
    expect(me!.stunned).toEqual([[1, 2]]);
    expect([me!.berserk, foe!.berserk]).toEqual([[], [3]]);
  });
});

describe('the pictures', () => {
  it('every hero with drawings in the fan kit has one per pose; the others use their portrait', () => {
    const without = [...data.heroes.values()].filter((h) => !heroPose(h.icon, 'idle') || !heroPose(h.icon, 'attack') || !heroPose(h.icon, 'dead')).map((h) => h.id);
    expect(without.sort()).toEqual(['bjorn', 'erwen']);
  });
  it("every enemy's poses are files that exist", () => {
    const posed = [...data.enemies.values()].filter((e) => e.poses);
    expect(posed.map((e) => e.id)).toContain('raid_boss');
    for (const e of posed) for (const p of Object.values(e.poses!)) expect(assetUrl(p), p).toBeTruthy();
  });
});

describe('on the Battle page', () => {
  beforeEach(() => {
    localStorage.clear();
    reloadSettings();
  });
  afterEach(cleanup);
  const profile = loadProfile({ path: 'p.yaml', text: 'basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: raven, stars: 3 }]\nactive_hero: raven' }, data).profile!;
  const lo = buildLoadout(data, profile, LayoutSchema.parse({ placements: [{ id: 'bow0', item: 'hunters_bow', x: 0, y: 0, rotation: 0, supply: false }] }));
  const battle = {
    mode: 'stage' as const,
    seed: 1,
    runs: 1,
    duration_s: 5,
    enemy: { id: 'x', name: 'Ogre', kind: 'monster' as const, hp: '500M', atk: '1K', block: 0, damage_reduction: 0, attacks: [], boss: false, starting_statuses: [], resistances: {}, vulnerabilities: {}, immunities: [], traits: [] },
  };
  const open = () => render(<BattlePanel loadout={lo} battle={battle} onChange={vi.fn()} />);
  const run = () => fireEvent.click(screen.getByRole('button', { name: 'Run battle' }));
  const animation = () => screen.findByRole('group', { name: 'Battle animation' });

  it('is off until switched on, and the choice is remembered', async () => {
    open();
    run();
    await waitFor(() => screen.getByText('LOSS', { exact: false }));
    expect(screen.queryByRole('group', { name: 'Battle animation' })).toBeNull();
    // Switched on after the fight: it shows the one that was run.
    fireEvent.click(screen.getByRole('switch', { name: 'Battle animations' }));
    await animation();
    reloadSettings();
    expect(getSettings().battleAnimations).toBe(true);
    fireEvent.click(screen.getByRole('switch', { name: 'Battle animations' }));
    expect(screen.queryByRole('group', { name: 'Battle animation' })).toBeNull();
  });

  it('an item shows its numbers with a click and hides them with another (tester, 2027-01-01)', async () => {
    setSettings({ battleAnimations: true });
    open();
    run();
    const box = within(await animation());
    fireEvent.click(box.getByRole('button', { name: 'Pause' }));
    fireEvent.change(box.getByRole('slider', { name: 'Time in the battle' }), { target: { value: '1' } });
    const bow = box.getByRole('button', { name: "Hunter's Bow" });
    fireEvent.click(bow);
    expect(bow.getAttribute('aria-pressed')).toBe('true');
    const card = () => box.queryByRole('group', { name: "Hunter's Bow now" });
    expect(card()!.textContent).toMatch(/Next in[\d.]+ s.*Cooldown1\.60 s.*Haste0%.*DMG\/hit.*Accuracy/);
    fireEvent.keyDown(bow, { key: 'Enter' });
    expect(card()).toBeNull();
    fireEvent.click(bow);
    fireEvent.click(box.getByRole('button', { name: 'Close' }));
    expect(card()).toBeNull();
  });

  it('can be paused, dragged, stepped and slowed down', async () => {
    setSettings({ battleAnimations: true });
    open();
    run();
    const box = within(await animation());
    fireEvent.click(box.getByRole('button', { name: 'Pause' }));
    box.getByRole('button', { name: 'Play' });
    fireEvent.change(box.getByRole('slider', { name: 'Time in the battle' }), { target: { value: '5' } });
    box.getByText('5.00');
    // The columns: my attacks so far, with the damage.
    const mine = box.getByRole('group', { name: 'You: attack so far' });
    expect(within(mine).getByTitle('Hits').textContent!.trim()).not.toBe('0');
    expect(within(mine).getByTitle('Damage').textContent).not.toBe('0');
    box.getByRole('group', { name: 'Ogre: defence so far' });
    fireEvent.change(box.getByRole('slider', { name: 'Time in the battle' }), { target: { value: '0' } });
    expect(within(mine).getByTitle('Hits').textContent!.trim()).toBe('0');
    fireEvent.change(box.getByRole('slider', { name: 'Time in the battle' }), { target: { value: '5' } });
    fireEvent.click(box.getByRole('button', { name: 'Previous moment' }));
    expect(box.getAllByTitle(/^Hunter's Bow: (Miss|.* DMG)/).length).toBeGreaterThan(0);
    expect(box.queryByText('5.00')).toBeNull();
    // Burn's notes once took the bag dots' style by sharing the class name.
    expect(document.querySelectorAll('.rp-note.dot, .rp-note.block')).toHaveLength(0);
    fireEvent.click(box.getByRole('radio', { name: '0.25×' }));
    expect(getSettings().animationSpeed).toBe(0.25);
    expect(box.getByRole('radio', { name: '0.25×' }).getAttribute('aria-checked')).toBe('true');
  });
});
