// @vitest-environment jsdom
/** Monster builder (user, 2026-12-12): build a monster's 6x5 bag with game and custom items, copy it as a code, load a code back. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { decodeMonsterCode, emptyMonster, encodeMonsterCode, monsterCodeFromHash } from '../../src/engine/saves/monsterCode';
import { MonsterMaker } from '../../src/ui/components/MonsterMaker';
import { blankCustomItem, customFromGame, monsterIssues, movePlacement, place, removeCustomItem, updateCustomItem } from '../../src/ui/state/monsterOps';

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
afterEach(cleanup);
beforeEach(() => localStorage.clear());

describe('monster bag operations', () => {
  it('places items on free cells only, inside the 6x5 bag, and records their cells', () => {
    let m = emptyMonster();
    const r1 = place(m, data, { kind: 'game', id: 'torch' }, { x: 5, y: 3, rotation: 0 });
    expect(typeof r1).not.toBe('string');
    m = r1 as typeof m;
    expect(m.placements[0]!.cells).toEqual([23, 29]); // F4, F5
    expect(place(m, data, { kind: 'game', id: 'junk' }, { x: 5, y: 4, rotation: 0 })).toMatch(/in the way/);
    expect(place(m, data, { kind: 'game', id: 'torch' }, { x: 0, y: 4, rotation: 0 })).toMatch(/off the bag/);
    expect(movePlacement(m, data, 0, { x: 4, y: 4, rotation: 90 })).toMatchObject({ placements: [{ cells: [28, 29], rotation: 90 }] });
  });

  it('removing a custom item takes its copies out and renumbers the later ones', () => {
    let m = { ...emptyMonster(), custom_items: [blankCustomItem(1), blankCustomItem(2)] };
    m = place(m, data, { kind: 'custom', index: 0 }, { x: 0, y: 0, rotation: 0 }) as typeof m;
    m = place(m, data, { kind: 'custom', index: 1 }, { x: 1, y: 0, rotation: 0 }) as typeof m;
    const out = removeCustomItem(m, 0);
    expect(out.custom_items.map((c) => c.name)).toEqual(['Item 2']);
    expect(out.placements).toMatchObject([{ item: { kind: 'custom', index: 0 }, cells: [1] }]);
  });

  it('a custom item that grows is laid out again; copies that no longer fit leave the bag', () => {
    let m = { ...emptyMonster(), custom_items: [blankCustomItem(1)] };
    m = place(m, data, { kind: 'custom', index: 0 }, { x: 0, y: 0, rotation: 0 }) as typeof m;
    m = place(m, data, { kind: 'custom', index: 0 }, { x: 5, y: 0, rotation: 0 }) as typeof m;
    const wide = { ...m.custom_items[0]!, shape: [{ x: 0, y: 0 }, { x: 1, y: 0 }] };
    const r = updateCustomItem(m, data, 0, wide);
    expect(r.removed).toBe(1);
    expect(r.monster.placements).toMatchObject([{ cells: [0, 1] }]);
  });

  it('copies a game item as a starting point, numbers left to the player', () => {
    const c = customFromGame(data, 'torch')!;
    expect(c).toMatchObject({ name: 'Torch', based_on: 'torch', tags: ['weapon'], shape: [{ x: 0, y: 0 }, { x: 0, y: 1 }] });
    expect(c.damage).toBeUndefined();
  });

  it('asks for the name, HP, items, and the combat power when a weapon damage is given', () => {
    const text = (m: ReturnType<typeof emptyMonster>) => monsterIssues(m, data).filter((i) => i.level === 'error').map((i) => i.text).join(' | ');
    expect(text(emptyMonster())).toMatch(/name.*HP.*items/);
    let m = { ...emptyMonster(), name: 'Goblin', hp: 1e6, custom_items: [{ ...blankCustomItem(1), damage: 5000 }] };
    m = place(m, data, { kind: 'custom', index: 0 }, { x: 0, y: 0, rotation: 0 }) as typeof m;
    expect(text(m)).toMatch(/combat power/);
    expect(text({ ...m, combat_power: 2e6 })).toBe('');
  });
});

describe('the Monster builder page', () => {
  it('places Junk with clicks, makes a code, and loads it back', () => {
    render(<MonsterMaker data={data} />);
    fireEvent.change(screen.getByLabelText('Monster name'), { target: { value: 'Goblin Minion' } });
    fireEvent.change(screen.getByLabelText('Monster HP'), { target: { value: '12.5M' } });
    fireEvent.change(screen.getByLabelText('Monster starting Block'), { target: { value: '300K' } });
    // Junk is offered first, as a 1x1 item.
    fireEvent.click(screen.getByText('Junk'));
    const bag = screen.getByRole('grid', { name: 'Monster bag' });
    fireEvent.mouseEnter(within(bag).getByLabelText('C2'));
    fireEvent.click(within(bag).getByLabelText('C2'));
    expect(within(bag).getByLabelText('C2: Junk')).toBeTruthy();
    expect(screen.getByText('C2')).toBeTruthy(); // listed under "In the bag"
    const code = (screen.getByLabelText('Monster code') as HTMLTextAreaElement).value;
    const back = decodeMonsterCode(code).monster;
    expect(back).toMatchObject({ name: 'Goblin Minion', hp: 12_500_000, block: 300_000, placements: [{ item: { kind: 'game', id: 'junk' }, cells: [8] }] });

    // Start over, then load the code.
    fireEvent.click(screen.getByText('Start over'));
    expect((screen.getByLabelText('Monster name') as HTMLInputElement).value).toBe('');
    fireEvent.change(screen.getByLabelText('Paste a monster code'), { target: { value: code } });
    fireEvent.click(screen.getByText('Load (replaces this monster)'));
    expect((screen.getByLabelText('Monster name') as HTMLInputElement).value).toBe('Goblin Minion');
    expect((screen.getByLabelText('Monster HP') as HTMLInputElement).value).toBe('12500000');
    expect(within(bag).getByLabelText('C2: Junk')).toBeTruthy();
  });

  it('makes a custom item and places it; a broken code says why', () => {
    render(<MonsterMaker data={data} />);
    fireEvent.click(screen.getByText('+ New item'));
    fireEvent.change(screen.getByLabelText('Item name'), { target: { value: 'Rusty Club' } });
    fireEvent.change(screen.getByLabelText('Weapon damage'), { target: { value: '48.5K' } });
    const bag = screen.getByRole('grid', { name: 'Monster bag' });
    fireEvent.mouseEnter(within(bag).getByLabelText('A1'));
    fireEvent.click(within(bag).getByLabelText('A1'));
    expect(within(bag).getByLabelText('A1: Rusty Club')).toBeTruthy();
    expect(screen.getByText(/Add its combat power/)).toBeTruthy();
    const m = decodeMonsterCode((screen.getByLabelText('Monster code') as HTMLTextAreaElement).value).monster;
    expect(m.custom_items[0]).toMatchObject({ name: 'Rusty Club', damage: 48_500 });

    fireEvent.change(screen.getByLabelText('Paste a monster code'), { target: { value: encodeMonsterCode(m).slice(0, -3) } });
    fireEvent.click(screen.getByText('Load (replaces this monster)'));
    expect(screen.getByText(/Couldn't read it: the code is (damaged|cut off)/)).toBeTruthy();
  });

  it('keeps the monster in this browser between visits', () => {
    render(<MonsterMaker data={data} />);
    fireEvent.change(screen.getByLabelText('Monster name'), { target: { value: 'Flying Mantis' } });
    cleanup();
    render(<MonsterMaker data={data} />);
    expect((screen.getByLabelText('Monster name') as HTMLInputElement).value).toBe('Flying Mantis');
  });

  it('opens a monster test link (#monster=…), keeping the open draft to go back to', () => {
    const code = encodeMonsterCode({ ...emptyMonster(), name: 'Young Frostfang', hp: 45_840_000 });
    const link = `#monster=${encodeURIComponent(code).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`;
    expect(monsterCodeFromHash(link)).toBe(code);
    expect(monsterCodeFromHash('#other')).toBeNull();
    render(<MonsterMaker data={data} />);
    fireEvent.change(screen.getByLabelText('Monster name'), { target: { value: 'My draft' } });
    cleanup();
    render(<MonsterMaker data={data} linkCode={monsterCodeFromHash(link)} />);
    expect((screen.getByLabelText('Monster name') as HTMLInputElement).value).toBe('Young Frostfang');
    expect(screen.getByText(/from a test link/)).toBeTruthy();
    fireEvent.click(screen.getByText('Back to my draft'));
    expect((screen.getByLabelText('Monster name') as HTMLInputElement).value).toBe('My draft');
  });

  it('has no grade picker: a boss (from its round) is shown, other monsters go by name', () => {
    render(<MonsterMaker data={data} />);
    expect(screen.queryByRole('radiogroup', { name: 'Monster grade' })).toBeNull();
    expect(screen.queryByText(/Boss \(boss round\)/)).toBeNull();
    cleanup();
    render(<MonsterMaker data={data} linkCode={encodeMonsterCode({ ...emptyMonster(), name: 'Skeleton Bat Boss', grade: 'boss' })} />);
    expect(screen.getByText('Boss (boss round)')).toBeTruthy();
  });

  it('a broken test link says so and keeps the draft', () => {
    render(<MonsterMaker data={data} linkCode="Mnot-a-code" />);
    expect(screen.getByText(/doesn't hold a monster/)).toBeTruthy();
  });
});
