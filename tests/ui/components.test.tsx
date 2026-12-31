// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildSynergyReport } from '../../src/engine/effects/synergy';
import { aggregateStats } from '../../src/engine/stats';
import { validateLoadout } from '../../src/engine/validate';
import { BagGrid } from '../../src/ui/components/BagGrid';
import type { DragItem } from '../../src/ui/drag';
import { BattlePanel } from '../../src/ui/components/BattlePanel';
import { combatData, combatLoadout } from '../combat-fixture';
import { ItemBrowser } from '../../src/ui/components/ItemBrowser';
import { BuildStats, PetsEditor, petPoints } from '../../src/ui/components/SetupEditors';
import { StatsPanel } from '../../src/ui/components/StatsPanel';
import { ItemDrawer } from '../../src/ui/components/ItemDrawer';
import { makeData, makeLoadout, makeProfile, PROFILE } from '../helpers';

afterEach(cleanup);

/** A pointer event at (x, y) (jsdom has no PointerEvent; React only looks at the type). */
const ptr = (el: Element, type: string, x: number, y: number) => fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));


const data = makeData();
const profile = makeProfile(data);
// Glove at (0,0) touches the sword at (1,0); a pup overlaps the sword at (1,1).
const LAYOUT = `
placements:
  - { id: g1, item: glove, x: 0, y: 0 }
  - { id: sword, item: sword, x: 1, y: 0 }
  - { id: pup, item: pup, x: 1, y: 1 }
`;

function renderGrid(overrides: Partial<Parameters<typeof BagGrid>[0]> = {}) {
  const loadout = makeLoadout(data, profile, LAYOUT);
  const props = {
    loadout,
    issues: validateLoadout(loadout),
    selected: null,
    hovered: null,
    maskEdit: false,
    onSelect: vi.fn(),
    onHover: vi.fn(),
    onToggleMask: vi.fn(),
    onDrop: vi.fn(),
    onKey: vi.fn(),
    ...overrides,
  };
  const utils = render(<BagGrid {...props} />);
  return { ...utils, props };
}

describe('BagGrid', () => {
  it('draws the bag mask, the items, and overlapping cells in red', () => {
    const { container } = renderGrid();
    expect(container.querySelectorAll('.cell.on')).toHaveLength(48);
    expect(container.querySelectorAll('.item-cell')).toHaveLength(1 + 2 + 1);
    expect(container.querySelectorAll('.red-cell')).toHaveLength(1);
    expect(container.querySelectorAll('.item-cell.invalid')).toHaveLength(3); // both sword cells + pup
  });

  it('shows the dots of the hovered item and the items they touch', () => {
    const { container } = renderGrid({ hovered: 'g1' });
    const dots = [...container.querySelectorAll('.dot')].map((d) => d.className);
    expect(dots.sort()).toEqual(['dot outside', 'dot touches']);
    expect([...container.querySelectorAll('.item-cell.touched')].map((c) => (c as HTMLElement).title)).toEqual(['Sword', 'Sword']);
  });

  it('passes keyboard controls on', () => {
    const { container, props } = renderGrid({ selected: 'sword' });
    fireEvent.keyDown(container.querySelector('.bag')!, { key: 'ArrowLeft' });
    fireEvent.keyDown(container.querySelector('.bag')!, { key: ' ' });
    fireEvent.keyDown(container.querySelector('.bag')!, { key: 'x' });
    expect(vi.mocked(props.onKey).mock.calls).toEqual([['left'], ['rotate']]);
  });

  it('toggles bag cells in mask-edit mode and selects items on click', () => {
    const { container, props } = renderGrid({ maskEdit: true });
    fireEvent.click(container.querySelectorAll('.cell')[9]!);
    expect(props.onToggleMask).toHaveBeenCalledWith(1, 1);
    fireEvent.click(container.querySelector('.item-cell')!);
    expect(props.onSelect).toHaveBeenCalledWith('g1');
  });

  it('while an item is held, shows where it would land; Escape puts it back', () => {
    const dropTarget = vi.fn((_d: DragItem, x: number, y: number) => ({ x, y, cells: [{ x, y }, { x, y: y + 1 }], valid: x > 0 }));
    const { container, props } = renderGrid({ dropTarget });
    const sword = [...container.querySelectorAll<HTMLElement>('.item-cell')].find((c) => c.title.startsWith('Sword'))!;
    const bag = container.querySelector('.bag')!;
    ptr(sword, 'pointerdown', 45, 5);
    // Bag at 0,0 in jsdom with a 1-cell margin: clientX 2.5 cells = bag x 1.
    ptr(bag, 'pointermove', 40 * 2 + 5, 40 + 5);
    expect(dropTarget).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'placed', id: 'sword', item: 'sword' }), 1, 0);
    expect(container.querySelectorAll('.drop-preview')).toHaveLength(2);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(container.querySelectorAll('.drop-preview')).toHaveLength(0);
    ptr(bag, 'pointerup', 40 * 2 + 5, 40 + 5);
    expect(props.onDrop).not.toHaveBeenCalled();
  });

  it('clicking the selected item again rotates it', () => {
    const onRotate = vi.fn();
    const { container, props } = renderGrid({ selected: 'sword', onRotate });
    const sword = [...container.querySelectorAll<HTMLElement>('.item-cell')].find((c) => c.title.startsWith('Sword'))!;
    fireEvent.click(sword);
    expect(onRotate).toHaveBeenCalledWith('sword');
    fireEvent.click(container.querySelector('.item-cell')!); // the glove: selects it
    expect(props.onSelect).toHaveBeenCalledWith('g1');
  });

  it('an item that sticks out does not move the bag', () => {
    const size = (y: number) => {
      const { container } = renderGrid({ loadout: makeLoadout(data, profile, LAYOUT.replace('item: sword, x: 1, y: 0', `item: sword, x: 1, y: ${y}`)) });
      const { width, height } = container.querySelector<HTMLElement>('.bag')!.style;
      const drawn = container.querySelectorAll('.item-cell').length;
      cleanup();
      return { width, height, drawn };
    };
    expect(size(-3)).toEqual(size(0));
  });
});

describe('StatsPanel', () => {
  it('shows an item\'s cast time, marked as an assumption; an item without one shows none', () => {
    const loadout = makeLoadout(data, profile, LAYOUT);
    const stats = aggregateStats(loadout);
    const s = { ...stats.items.get('sword')!, castS: 0.4 };
    const syn = buildSynergyReport(loadout).get('sword');
    const { rerender } = render(<ItemDrawer s={s} syn={syn} start={undefined} names={(id) => id} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /^Cast time/ }));
    expect(screen.getByLabelText('Cast time: where it comes from').textContent).toContain('assumption');
    expect(screen.getByRole('button', { name: /^Cast time/ }).textContent).toBe('Cast0.4s');
    rerender(<ItemDrawer s={{ ...s, castS: null }} syn={syn} start={undefined} names={(id) => id} onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: /^Cast time/ })).toBeNull();
  });

  it('opens the selected item breakdown and synergies in the side panel', () => {
    const loadout = makeLoadout(data, profile, LAYOUT);
    const stats = aggregateStats(loadout);
    const onClose = vi.fn();
    render(<ItemDrawer s={stats.items.get('sword')!} syn={buildSynergyReport(loadout).get('sword')} start={undefined} names={(id) => id} onClose={onClose} />);
    expect(screen.getByRole('complementary', { name: 'Item details' })).toBeTruthy();
    // The stats on one line (2026-12-14): Cooldown 2 s / (1 + 10% + 15%), a click opens where the haste comes from.
    const cd = screen.getByRole('button', { name: /^Cooldown/ });
    expect(cd.querySelector('.idr-val')!.textContent).toBe('1.60s');
    fireEvent.click(cd);
    const why = screen.getByLabelText('Cooldown: where it comes from');
    expect([...why.querySelectorAll('.idr-parts li')].map((li) => li.textContent)).toContain('+15% Glove');
    // What boosts it: the item's name as a chip, then the effect.
    const boosted = screen.getByRole('region', { name: 'Boosted by' });
    expect(boosted.querySelector('.idr-chip')!.textContent).toBe('Glove');
    fireEvent.click(screen.getByLabelText('Close item details'));
    expect(onClose).toHaveBeenCalled();
  });

  it("doesn't list an item as boosted by itself (owner, 2026-12-28: Friendly Dog)", () => {
    const text = 'On [dot] Weapon Hit: 50% chance to Attack.';
    const dogs = { ...data, items: new Map([...data.items, ['sword', { ...data.items.get('sword')!, effects: [{ text, trigger: 'on_weapon_hit', watch: 'dots', chance_pct: 50, target: 'self_item', action: 'attack' }] } as never]]) };
    const loadout = makeLoadout(dogs, profile, LAYOUT);
    const s = aggregateStats(loadout).items.get('sword')!;
    const syn = buildSynergyReport(loadout).get('sword')!;
    expect(syn.receives.some((r) => r.from === 'sword')).toBe(true); // it's in the report …
    const { unmount } = render(<ItemDrawer s={s} syn={syn} start={undefined} names={(id) => id} onClose={() => {}} />);
    expect([...screen.getByRole('region', { name: 'Boosted by' }).querySelectorAll('.idr-chip')].map((c) => c.textContent)).toEqual(['Glove']);
    unmount();
    render(<ItemDrawer s={s} syn={{ ...syn, receives: syn.receives.filter((r) => r.from === 'sword') }} start={undefined} names={(id) => id} onClose={() => {}} />);
    expect(screen.queryByRole('region', { name: 'Boosted by' })).toBeNull(); // … but not in the box
  });
});

describe('ItemBrowser', () => {
  it('filters as I type, leaves gear out (the Gear box places it) and marks items that need a shape', () => {
    const onPick = vi.fn();
    const onEdit = vi.fn();
    const noShape = { ...data, items: new Map([...data.items, ['stone', { ...data.items.get('stone')!, shape: null }]]) } as typeof data;
    const { container } = render(<ItemBrowser data={noShape} supplyIds={new Set(['rock'])} onPick={onPick} onEdit={onEdit} />);
    fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'ban' } });
    expect(container.querySelectorAll('.list-row')).toHaveLength(0); // Band is a ring
    fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'stone' } });
    const rows = container.querySelectorAll('.list-row');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toMatch(/Stone.*needs shape/);
    fireEvent.click(rows[0]!);
    expect(onEdit).toHaveBeenCalled(); // no shape → open the editor
    fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'rock' } });
    fireEvent.click(container.querySelector('.list-row')!);
    expect(onPick.mock.calls[0]![0].id).toBe('rock');
    expect(container.querySelector(".list-row")!.textContent).toMatch(/starting eq./);
  });
});

describe('build setup editors', () => {
  it('commits valid K/M/B stats and rejects invalid ones', () => {
    const onChange = vi.fn();
    const p = makeProfile(data, PROFILE);
    render(<BuildStats data={data} profile={p} update={(fn) => { const next = structuredClone(p); fn(next); onChange(next); }} />);
    fireEvent.change(screen.getByLabelText('ATK'), { target: { value: '1.5m' } });
    expect(onChange.mock.calls[0]![0].basic_stats.atk).toBe('1.5M');
    fireEvent.change(screen.getByLabelText('ATK'), { target: { value: '1.5x' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/like 4M, 1\.34M, 812\.5K/)).toBeTruthy();
  });

  it('shows the pet activation budget', () => {
    const p = makeProfile(data, `${PROFILE}pets: [{ id: wolf, stars: 1 }, { id: cat, stars: 0 }, { id: rockpet, stars: 0, active: false }]\n`);
    render(<PetsEditor data={data} profile={p} update={vi.fn()} />);
    expect(screen.getByTitle('Active pets cost 5 / 5 points')).toBeTruthy();
    expect(petPoints(data, p)).toEqual({ used: 5, max: 5 });
  });
});

describe('BattlePanel', () => {
  it('runs a battle against an enemy typed in, and shows the result and log', async () => {
    const onChange = vi.fn();
    const data = combatData();
    const loadout = combatLoadout(['sure'], '', data);
    const battle = {
      mode: 'stage',
      seed: 1,
      runs: 1,
      enemy: {
        id: 'x', name: 'Target', hp: '450K', atk: 0, block: 0, damage_reduction: 0, attacks: [], boss: false,
        starting_statuses: [], resistances: {}, vulnerabilities: {}, immunities: [], traits: [],
      },
    };
    render(<BattlePanel loadout={loadout} battle={battle} onChange={onChange} />);
    fireEvent.click(screen.getByText('Run battle'));
    expect((await screen.findByText('after 0.5s')).closest('.result-banner')!.textContent).toMatch(/^Win after 0\.5s/);
    expect(screen.getByText(/Event log/)).toBeTruthy();
    // My breakdown, then the enemy's in its own tab.
    expect(within(screen.getByRole('table', { name: 'My Overview' })).getByText('Sure Shot')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /⚔ Target/ }));
    expect(within(screen.getByRole('table', { name: '⚔ Target Overview' })).queryByText('Sure Shot')).toBeNull();
    fireEvent.change(screen.getByLabelText('Runs'), { target: { value: '20' } });
    expect(onChange.mock.calls.at(-1)![0].runs).toBe(20);
  });

  it('copies the battle log, or saves it as a .txt file (user, 2026-12-14)', async () => {
    const data = combatData();
    const loadout = combatLoadout(['sure'], '', data);
    const enemy = { id: 'x', name: 'Target', hp: '450K', atk: 0, block: 0, damage_reduction: 0, attacks: [], boss: false, starting_statuses: [], resistances: {}, vulnerabilities: {}, immunities: [], traits: [] };
    render(<BattlePanel loadout={loadout} battle={{ mode: 'stage', seed: 1, runs: 1, enemy }} onChange={vi.fn()} />);
    fireEvent.click(screen.getByText('Run battle'));
    await screen.findByText('after 0.5s');
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByText('Copied')).toBeTruthy();
    const text = writeText.mock.calls[0]![0] as string;
    expect(text.split('\n')[0]).toBe('Battle log: seed 1 vs Target');
    expect(text).toMatch(/^ {2}0\.\ds /m);
    const create = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('battle-log-target-seed-1.txt');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save .txt' }));
    expect(click).toHaveBeenCalledTimes(1);
    expect((create.mock.calls[0] as unknown as [Blob])[0].type).toMatch(/^text\/plain/);
    click.mockRestore();
  });

  it('turns a typed-in enemy into a full build (a copy of mine) and offers to edit it', () => {
    const onChange = vi.fn();
    const onEditEnemy = vi.fn();
    const data = combatData();
    const loadout = combatLoadout(['sure'], '', data);
    const mine = { profile: loadout.profile, placements: [{ id: 's', item: 'sure', x: 0, y: 0, rotation: 0 as const, supply: false }] };
    const enemy = { id: 'x', name: 'Mirror', hp: '1M', atk: 0, block: 0, damage_reduction: 0, attacks: [], boss: false, starting_statuses: [], resistances: {}, vulnerabilities: {}, immunities: [], traits: [] };
    const { rerender } = render(<BattlePanel loadout={loadout} battle={{ mode: 'stage', seed: 1, runs: 1, enemy }} onChange={onChange} myBuild={() => mine} layoutAsBuild={vi.fn()} onEditEnemy={onEditEnemy} />);
    fireEvent.click(screen.getByLabelText(/Full build/));
    const next = onChange.mock.calls.at(-1)![0];
    expect(next.enemy.build.placements).toHaveLength(1);
    rerender(<BattlePanel loadout={loadout} battle={next} onChange={onChange} myBuild={() => mine} layoutAsBuild={vi.fn()} onEditEnemy={onEditEnemy} />);
    expect(screen.queryByLabelText('Enemy HP')).toBeNull(); // HP comes from the build
    fireEvent.click(screen.getByText('Edit enemy build'));
    expect(onEditEnemy).toHaveBeenCalled();
  });
});
