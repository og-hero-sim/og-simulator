// @vitest-environment jsdom
/** Image view Gear (user, 2026-12-13): every piece for a slot as a picture, never a text list; with room beside the
 *  2×3 slots, the weapon's pictures always show. */
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema } from '../../src/engine/model';
import { GearEditor } from '../../src/ui/components/SetupEditors';
import { POPOUT_CLOSE_MS } from '../../src/ui/components/SlotPopout';

afterEach(cleanup);
const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const p = loadProfile({ path: 'p.yaml', text: 'basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\n' }, data).profile!;
const lo = buildLoadout(data, p, LayoutSchema.parse({ placements: [] }));

describe('compact Gear pictures', () => {
  it('a clicked slot lists every piece for it as a picture, no dropdown; clicking one equips it', () => {
    const update = vi.fn();
    render(<GearEditor data={data} profile={p} update={update} loadout={lo} compact />);
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.click(screen.getByRole('listitem', { name: 'shield 1: empty' }));
    const pics = screen.getByRole('listbox', { name: 'shield 1 options' });
    const shields = [...data.gear.values()].filter((g) => g.slot === 'shield');
    expect(within(pics).getAllByRole('option')).toHaveLength(shields.length);
    expect(pics.querySelectorAll('img').length).toBe(shields.filter((g) => g.icon).length);
    expect(document.querySelector('.pic-select')).toBeNull();
    fireEvent.click(within(pics).getByRole("option", { name: shields[0]!.name }));
    expect(update).toHaveBeenCalled();
  });
  it('the picker pops out only on a click and closes on Escape or ✕ (user, 2026-12-13)', () => {
    render(<GearEditor data={data} profile={p} update={vi.fn()} loadout={lo} compact />);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('listitem', { name: 'ring 1: empty' }));
    expect(screen.getByRole('dialog', { name: 'Ring 1' })).toBeTruthy();
    expect(screen.getByRole('listbox', { name: 'ring 1 options' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('listitem', { name: 'weapon 1: empty' }));
    // Leaving closes it after a short grace delay (user, 2026-12-14).
    vi.useFakeTimers();
    fireEvent.mouseLeave(document.querySelector('.slot-host')!);
    act(() => void vi.advanceTimersByTime(POPOUT_CLOSE_MS + 10));
    expect(screen.queryByRole('dialog')).toBeNull();
    vi.useRealTimers();
  });
  it('S-rank gear starts at epic: picking one moves a lower rarity up, and its rarity list starts at epic', () => {
    const sWeapon = [...data.gear.values()].find((g) => g.slot === 'weapon' && g.s_rank)!;
    const update = vi.fn();
    render(<GearEditor data={data} profile={p} update={update} loadout={lo} compact />);
    fireEvent.click(screen.getByRole('listitem', { name: 'weapon 1: empty' }));
    fireEvent.click(within(screen.getByRole('listbox', { name: 'weapon 1 options' })).getByRole('option', { name: sWeapon.name }));
    const c = structuredClone(p);
    update.mock.calls[0]![0](c);
    expect(c.gear.weapon).toMatchObject({ id: sWeapon.id, rarity: 'epic' });
    cleanup();
    render(<GearEditor data={data} profile={c} update={vi.fn()} loadout={lo} compact />);
    fireEvent.click(screen.getAllByRole('listitem')[0]!);
    const opts = within(screen.getByRole('radiogroup', { name: 'Rarity' })).getAllByRole('radio').map((o) => o.textContent);
    expect(opts).toEqual(['Epic', 'Legendary', 'Mythic']);
  });
});
