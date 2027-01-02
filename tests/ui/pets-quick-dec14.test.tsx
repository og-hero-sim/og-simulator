// @vitest-environment jsdom
/**
 * Pets turn on / off from their tile in one click, without opening the pet; the "Pet spawns" switch under the
 * bag shows or hides pets' and skins' items in the bag (user, 2026-12-14).
 */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir, readDataDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { solidLayout, syncSpawnPlacements, withoutSpawnPlacements, withPetSpawns } from '../../src/engine/combat/spawns';
import { findFirstFit, footprintOf } from '../../src/engine/bag';
import { landing } from '../../src/ui/state/bagEdit';
import type { DragItem } from '../../src/ui/drag';
import type { Profile } from '../../src/engine/model';

const ROOT = join(__dirname, '..', '..');
vi.mock('../../src/ui/api', () => ({
  fetchSnapshot: vi.fn(async () => ({ data: readDataDir(join(ROOT, 'data')), profile: null, layouts: [] })),
  downloadText: vi.fn(),
  saveManualEntry: vi.fn(),
  deleteManualEntry: vi.fn(),
}));
import { App } from '../../src/ui/App';
import { PetsEditor } from '../../src/ui/components/PetsEditor';
import { browserStore, lastBuild } from '../../src/ui/saves';
import { goTo } from './nav';
import { DEFAULT_SETTINGS, getSettings, setSettings } from '../../src/ui/settings';

const data = loadGameDataFromDir(join(ROOT, 'data')).data;

afterEach(() => {
  cleanup();
  setSettings({ ...DEFAULT_SETTINGS });
});
beforeEach(() => localStorage.clear());

const prof = (extra = '') =>
  loadProfile({ path: 'p.yaml', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: raven, stars: 8 }]\nactive_hero: raven\n${extra}` }, data).profile!;

function Host({ start, onChange }: { start: Profile; onChange: (p: Profile) => void }) {
  const [p, setP] = useState(start);
  const update = (fn: (x: Profile) => void) =>
    setP((old) => {
      const c = structuredClone(old);
      fn(c);
      onChange(c);
      return c;
    });
  return <PetsEditor data={data} profile={p} update={update} compact />;
}

describe('one-click pet activation (compact Pets box)', () => {
  it("each pet tile has an on / off switch that flips Active without opening the pet; empty slots have none", () => {
    let last: Profile | null = null;
    render(<Host start={prof('pets: [{ id: venomous_spider, stars: 0, active: false }, { id: butterfly, stars: 0, active: true }]\n')} onChange={(p) => (last = p)} />);
    const slots = screen.getByRole('list', { name: 'Pet slots' });
    const spider = screen.getByRole('switch', { name: 'Activate Venomous Spider' });
    expect(spider.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('switch', { name: 'Activate Butterfly' }).getAttribute('aria-checked')).toBe('true');
    expect(within(slots).getAllByRole('switch').length).toBe(2); // none on the empty slots
    fireEvent.click(spider);
    expect(last!.pets[0]!.active).toBe(true);
    expect(screen.getByRole('switch', { name: 'Activate Venomous Spider' }).getAttribute('aria-checked')).toBe('true');
    // The tile is no longer dimmed, and nothing opened.
    expect(within(slots).getByRole('listitem', { name: /^Pet 1:/ }).className).not.toContain('dim');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Activate Butterfly' }));
    expect(last!.pets[1]!.active).toBe(false);
    expect(within(slots).getByRole('listitem', { name: /^Pet 2:.*not active/ }).className).toContain('dim');
  });

  it('clicking the picture itself still opens the pet', () => {
    render(<Host start={prof('pets: [{ id: butterfly, stars: 0, active: true }]\n')} onChange={() => undefined} />);
    fireEvent.click(within(screen.getByRole('list', { name: 'Pet slots' })).getByRole('listitem', { name: /^Pet 1:/ }));
    expect(screen.getByRole('button', { name: 'Remove pet' })).toBeTruthy();
  });
});

describe('pet spawns are shadows other items go over (user, 2026-12-14)', () => {
  const spider = () => prof('pets: [{ id: venomous_spider, stars: 0, active: true }]\n');
  const sacks = (l: { placements: { item: string; x: number; y: number }[] }) => l.placements.filter((p) => p.item === 'venomous_spider_egg_sack');
  const settled = () => buildLoadout(data, spider(), syncSpawnPlacements(buildLoadout(data, spider(), { placements: [] }))!);

  it('a spawn under another item moves to the first free spot; the rest stay put', () => {
    const lo = settled();
    const before = sacks(lo.layoutData);
    expect(before).toHaveLength(12);
    const under = before[0]!;
    const next = syncSpawnPlacements(buildLoadout(data, spider(), { ...lo.layoutData, placements: [...lo.layoutData.placements, { item: 'rock', x: under.x, y: under.y, rotation: 0 as const, supply: false }] }))!;
    const after = sacks(next);
    expect(after).toHaveLength(12);
    expect(after.some((p) => p.x === under.x && p.y === under.y)).toBe(false);
    for (const p of before.slice(1)) expect(after.some((q) => q.x === p.x && q.y === p.y)).toBe(true);
    expect(next.placements.find((p) => p.item === 'rock')).toMatchObject({ x: under.x, y: under.y });
    expect(buildLoadout(data, spider(), next).layout.valid).toBe(true);
  });

  it('with no room left in the bag, the pushed-off spawns go to the storage box', () => {
    const lo = settled();
    const rocks: { item: string; x: number; y: number; rotation: 0; supply: boolean }[] = [];
    for (let y = 0; y < lo.bag.height; y++) for (let x = 0; x < lo.bag.width; x++) rocks.push({ item: 'rock', x, y, rotation: 0 as const, supply: false });
    const next = syncSpawnPlacements(buildLoadout(data, spider(), { ...lo.layoutData, placements: [...lo.layoutData.placements, ...rocks] }))!;
    expect(sacks(next)).toHaveLength(0);
    expect((next.storage ?? []).filter((p) => p.item === 'venomous_spider_egg_sack')).toHaveLength(12);
  });

  it('a held item may land on spawns (not on other items); clicking an item in puts it over them too', () => {
    const lo = settled();
    const sack = sacks(lo.layoutData)[0]!;
    const rock: DragItem = { kind: 'item', id: 'rock', item: 'rock', rotation: 0, grab: 0, inCell: { x: 0.5, y: 0.5 }, scope: 'b' };
    expect(landing(lo, rock, sack.x, sack.y)!.valid).toBe(true);
    const held: DragItem = { ...rock, id: 'venomous_spider_egg_sack', item: 'venomous_spider_egg_sack' };
    expect(landing(lo, held, sack.x, sack.y)!.valid).toBe(false);
    expect(findFirstFit(solidLayout(data, lo.layout), footprintOf(data.items.get('rock')!)!, 0)).toEqual({ x: 0, y: 0 });
  });
});

describe('hiding pet spawns', () => {
  it('withoutSpawnPlacements takes spawns out of the bag and storage; the battle still puts them in', () => {
    const profile = prof('pets: [{ id: venomous_spider, stars: 0, active: true }]\n');
    const layoutData = {
      placements: [
        { item: 'rock', x: 0, y: 0, rotation: 0 },
        { item: 'venomous_spider_egg_sack', x: 3, y: 3, rotation: 0 },
      ],
      storage: [{ item: 'venomous_spider_egg_sack', x: 0, y: 0, rotation: 0 }],
    } as Parameters<typeof withoutSpawnPlacements>[1];
    const out = withoutSpawnPlacements(data, layoutData)!;
    expect(out.placements.map((p) => p.item)).toEqual(['rock']);
    expect(out.storage).toBeUndefined();
    expect(withoutSpawnPlacements(data, out)).toBeNull();
    const r = withPetSpawns(buildLoadout(data, profile, out));
    expect([...r.loadout.layout.items.values()].filter((it) => it.def.id === 'venomous_spider_egg_sack').length).toBe(12);
  });

  it('the "Pet spawns" switch under the bag: on keeps them as bag items, off takes them out (and it remembers)', async () => {
    const store = browserStore(localStorage);
    await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }]\npets: [{ id: venomous_spider, stars: 0 }]\n');
    await store.writeBuild('b', 'version: 6\nhero: erwen\npets: [{ id: venomous_spider, active: true }]\nplacements: []\n');
    lastBuild.set('b');
    render(<App store={store} />);
    await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
    const sacks = () => document.querySelectorAll('.bag .item-cell[title^="Venomous Spider Egg Sack"]').length;
    await waitFor(() => expect(sacks()).toBeGreaterThan(0));
    const box = screen.getByLabelText('Pet spawns') as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    await waitFor(() => expect(sacks()).toBe(0));
    expect(getSettings().hideSpawns).toBe(true);
    fireEvent.click(screen.getByLabelText('Pet spawns'));
    await waitFor(() => expect(sacks()).toBeGreaterThan(0));
    expect(getSettings().hideSpawns).toBe(false);
  }, 30000);

  it("the opponent's bag has the switch too, and its spawns can be moved (Discord suggestion, 2027-01-02)", async () => {
    const store = browserStore(localStorage);
    await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }]\npets: [{ id: venomous_spider, stars: 0 }]\n');
    await store.writeBuild('Foe', 'version: 6\nhero: erwen\npets: [{ id: venomous_spider, active: true }]\nplacements: [{ item: rock, x: 0, y: 0, rotation: 0 }]\n');
    await store.writeBuild('b', 'version: 6\nhero: erwen\nplacements: []\n');
    lastBuild.set('b');
    render(<App store={store} />);
    await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
    const sacks = () => document.querySelectorAll('.bag-panel .bag .item-cell[title^="Venomous Spider Egg Sack"]').length;
    expect(screen.queryByLabelText('Pet spawns')).toBeNull();
    goTo('Battle', 'Arena');
    fireEvent.change(await screen.findByLabelText('Opponent build'), { target: { value: 'b:Foe' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit the opponent on the Build page' }));
    await screen.findByLabelText('Pet spawns');
    await waitFor(() => expect(sacks()).toBeGreaterThan(0));
    fireEvent.click(screen.getByLabelText('Pet spawns'));
    await waitFor(() => expect(sacks()).toBe(0));
    expect(document.querySelectorAll('.bag-panel .bag .item-cell[title^="Rock"]').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByLabelText('Pet spawns'));
    await waitFor(() => expect(sacks()).toBeGreaterThan(0));
    // Mine has none of it.
    fireEvent.click(screen.getByRole('radio', { name: 'My build' }));
    await waitFor(() => expect(sacks()).toBe(0));
  }, 30000);

  it('no switch when no pet or skin on the build puts items in the bag', async () => {
    const store = browserStore(localStorage);
    await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }]\n');
    await store.writeBuild('b', 'version: 4\nhero: erwen\nplacements: []\n');
    lastBuild.set('b');
    render(<App store={store} />);
    await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
    expect(screen.queryByLabelText('Pet spawns')).toBeNull();
  }, 30000);
});
