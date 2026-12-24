// @vitest-environment jsdom
/**
 * Screenshot import, round 2 (user, 2026-12-12): gear read from the picture goes into the Gear box with its rarity
 * flagged ("automatically change gear but flag the rarity"), and hovering a read item shows a coloured popup at once
 * instead of the browser's own tooltip.
 */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema } from '../../src/engine/model';
import { BagView } from '../../src/ui/components/ScreenshotImport';
import { GearEditor } from '../../src/ui/components/SetupEditors';
import { createImage } from '../../src/engine/screenshot/image';
import { equipFromScreenshot } from '../../src/ui/state/layoutOps';

afterEach(cleanup);

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const slotOf = (id: string) => data.gear.get(id)?.slot;
const gearIds = (slot: string) => [...data.gear.values()].filter((g) => g.slot === slot).map((g) => g.id);
const [w1, w2] = gearIds('weapon');
const [r1, r2, r3] = gearIds('ring');
const [s1] = gearIds('shield');
const item = [...data.items.keys()][0]!;
const empty = { weapon: null, shield: null, rings: [], gloves: [] };

describe('gear read from a screenshot', () => {
  it('equips each slot it shows; new pieces are flagged, items are ignored', () => {
    const { gear, unconfirmed } = equipFromScreenshot(empty, [item, w1!, r1!, r2!, r3!], slotOf);
    expect(gear.weapon).toMatchObject({ id: w1, rarity: 'common' });
    expect(gear.rings.map((r) => r.id)).toEqual([r1, r2]);
    expect(gear.shield).toBeNull();
    expect(unconfirmed).toEqual([w1, r1, r2]);
  });

  it('a piece already equipped keeps its rarity and tier and is not flagged; a new one takes the old rarity', () => {
    const had = { weapon: { id: w1!, rarity: 'epic' as const, tier: 2, level: 3 }, shield: { id: s1!, rarity: 'rare' as const, tier: 0, level: 1 }, rings: [], gloves: [] };
    const same = equipFromScreenshot(had, [w1!], slotOf);
    expect(same.gear.weapon).toEqual(had.weapon);
    expect(same.unconfirmed).toEqual([]);
    const other = equipFromScreenshot(had, [w2!], slotOf);
    expect(other.gear.weapon).toMatchObject({ id: w2, rarity: 'epic', tier: 0 });
    expect(other.unconfirmed).toEqual([w2]);
    // No shield in the picture: the equipped one stays.
    expect(other.gear.shield).toEqual(had.shield);
  });

  it('the Gear box flags the rarity until it is picked or confirmed', () => {
    const profile = loadProfile(
      { path: 'p.yaml', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\ngear:\n  weapon: { id: ${w1}, rarity: common, tier: 0 }\nheroes: [{ id: kai, stars: 0 }]\nactive_hero: kai\n` },
      data,
    ).profile!;
    const checked = vi.fn();
    const update = vi.fn();
    render(
      <GearEditor
        data={data}
        profile={profile}
        update={update}
        loadout={buildLoadout(data, profile, LayoutSchema.parse({ placements: [] }))}
        unsureRarity={new Set([w1!])}
        onRarityChecked={checked}
      />,
    );
    const rarity = screen.getByLabelText('Rarity');
    expect(rarity.className).toContain('field-warn');
    fireEvent.click(screen.getByRole('button', { name: /rarity\?/ }));
    expect(checked).toHaveBeenCalledWith(w1);
    fireEvent.change(rarity, { target: { value: 'epic' } });
    expect(checked).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalled();
  });
});

describe('hover popup on a read item', () => {
  const bag = { x: 0, y: 0, cols: 4, rows: 2, pitch: 16, confidence: 1, seen: [], spriteScale: 'game' } as never;
  const read = (confident: boolean) => ({ itemId: w1!, x: 0, y: 1, rotation: 0 as const, cells: [{ x: 0, y: 1 }, { x: 1, y: 1 }], score: 0.66, confident, runnerUp: { itemId: w2!, score: 0.6 } });
  const show = (confident: boolean) =>
    render(<BagView pic={{ img: createImage(64, 32), url: 'x.png' }} bag={bag} items={[read(confident) as never]} name={(id) => data.gear.get(id)!.name} icon={() => 'i.png'} />);

  it('shows at once, styled, with the name, score and runner-up (no browser title)', () => {
    const { container } = show(true);
    expect(screen.queryByRole('tooltip')).toBeNull();
    const cell = container.querySelector('.shot-cell')!;
    expect(cell.getAttribute('title')).toBeNull();
    fireEvent.pointerEnter(cell);
    const tip = screen.getByRole('tooltip');
    expect(tip.textContent).toContain(data.gear.get(w1!)!.name);
    expect(tip.textContent).toContain('66%');
    expect(tip.textContent).toContain(data.gear.get(w2!)!.name);
    expect(tip.className).not.toContain('unsure');
    fireEvent.pointerLeave(container.querySelector('.shot-bagview')!);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('is orange for an item it is not sure of', () => {
    const { container } = show(false);
    fireEvent.pointerEnter(container.querySelector('.shot-cell')!);
    expect(screen.getByRole('tooltip').className).toContain('unsure');
  });
});
