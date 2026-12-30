// @vitest-environment jsdom
/**
 * The Build tab (2026-10-19): items go straight into the bag, a second click rotates, Item details opens the
 * stats, a storage box and a bin beside the bag, items can't leave the bag by more than 4 cells, class bag
 * sizes, enhanced slots by hero skill, the Sort menu, filters on starting equipment, and the Battle tab.
 */
import { join } from 'node:path';
import { cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { parse } from 'yaml';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir, readDataDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema } from '../../src/engine/model';
import { availableSupplies } from '../../src/engine/validate';
import { readBuild, writeBuild } from '../../src/engine/saves';
import { currentPage, goTo } from './nav';

const ROOT = join(__dirname, '..', '..');
vi.mock('../../src/ui/api', () => ({
  fetchSnapshot: vi.fn(async () => ({ data: readDataDir(join(ROOT, 'data')), profile: null, layouts: [] })),
  downloadText: vi.fn(),
  saveManualEntry: vi.fn(),
  deleteManualEntry: vi.fn(),
}));
import { App } from '../../src/ui/App';
import { ItemBrowser } from '../../src/ui/components/ItemBrowser';
import { browserStore, lastBuild } from '../../src/ui/saves';
import { sizeMask } from '../../src/engine/bag';
import { enhancerOf } from '../../src/engine/enhanced';
import { bagSizesFor, sizeOf } from '../../src/ui/state/bagSizes';
import { sortEntries } from '../../src/ui/state/browser';
import { REACH, addStored, fromStorage, layoutToYaml, reachShift, removeStored, toStorage, updateStored, withIds } from '../../src/ui/state/layoutOps';

afterEach(cleanup);
/** A pointer event at (x, y) (jsdom has no PointerEvent; React only looks at the type). */
const ptr = (el: Element, type: string, x: number, y: number) => fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
beforeEach(() => localStorage.clear());
const data = loadGameDataFromDir(join(ROOT, 'data')).data;
const profile = (text: string) => loadProfile({ path: 'p.yaml', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\n${text}` }, data).profile!;

describe('storage beside the bag, and the 4-cell reach', () => {
  const l = withIds(LayoutSchema.parse({ placements: [{ item: 'hunters_bow', x: 0, y: 0, rotation: 90, supply: true }], storage: [{ item: 'black_bow', x: 0.2, y: 0.5 }] }));
  const bow = l.placements[0]!.id;

  it('items move between the bag and the storage keeping their id, rotation and starting-equipment mark', () => {
    expect(l.storage![0]!.id).toBe('black_bow#1');
    const stored = toStorage(l, bow, 0.5, 2);
    expect(stored.placements).toEqual([]);
    expect(stored.storage!.find((s) => s.id === bow)).toEqual({ id: bow, item: 'hunters_bow', x: 0.5, y: 1, rotation: 90, supply: true });
    const back = fromStorage(stored, bow, 3, 4);
    expect(back.placements).toEqual([{ id: bow, item: 'hunters_bow', x: 3, y: 4, rotation: 90, supply: true }]);
    expect(back.storage!.map((s) => s.id)).toEqual(['black_bow#1']);
    const added = addStored(back, 'hunters_bow', -1, 0.3);
    expect(added.id).toBe('hunters_bow#2'); // unique across the bag and the storage
    expect(added.layout.storage!.at(-1)).toMatchObject({ x: 0, y: 0.3 });
    expect(updateStored(added.layout, added.id, { rotation: 180 }).storage!.at(-1)!.rotation).toBe(180);
    expect(removeStored(removeStored(added.layout, added.id), 'black_bow#1').storage).toBeUndefined();
  });

  it('is saved with the build', () => {
    const r = readBuild(writeBuild(l));
    expect(r.notes).toEqual([]);
    expect(r.layout.storage).toEqual([{ id: 'black_bow#1', item: 'black_bow', x: 0.2, y: 0.5, rotation: 0, supply: false }]);
    expect(LayoutSchema.parse(parse(layoutToYaml(l))).storage).toEqual(r.layout.storage);
  });

  it('nothing goes further than 4 cells outside the bag', () => {
    expect(REACH).toBe(4);
    const bag = { width: 8, height: 6 };
    expect(reachShift([{ x: 2, y: 3 }], bag)).toEqual({ dx: 0, dy: 0 });
    expect(reachShift([{ x: -4, y: 9 }], bag)).toEqual({ dx: 0, dy: 0 });
    expect(reachShift([{ x: -6, y: 0 }, { x: -5, y: 0 }], bag)).toEqual({ dx: 2, dy: 0 });
    expect(reachShift([{ x: 0, y: 10 }, { x: 0, y: 12 }], bag)).toEqual({ dx: 0, dy: -3 });
    expect(reachShift([{ x: 13, y: -7 }], bag)).toEqual({ dx: -2, dy: 3 });
  });
});

describe('bag sizes by class', () => {
  it("every class has its x26, x32 and x38 besides the full bag, with that many cells", () => {
    for (const cls of ['ranger', 'warrior', 'wizard']) {
      const sizes = bagSizesFor(data, cls);
      expect(sizes.map((s) => s.name), cls).toEqual(['Full', 'x38', 'x32', 'x26']);
      for (const s of sizes.slice(1)) {
        expect(s.mask!.filter(Boolean).length, `${cls} ${s.name}`).toBe(Number(s.name.slice(1)));
        expect(s.mask!.length % 8).toBe(0);
        expect(sizeOf(s.mask!, sizes)).toBe(s.name);
      }
    }
    expect(bagSizesFor(data, null).map((s) => s.name)).toEqual(['Full']);
    expect(sizeOf(undefined, bagSizesFor(data, 'ranger'))).toBe('Full');
    expect(sizeOf([1, 0, 1], bagSizesFor(data, 'ranger'))).toBeNull();
  });

  it('narrower rows are centred in the 8 columns', () => {
    expect(sizeMask(['..##..'])).toEqual([0, 0, 0, 1, 1, 0, 0, 0]);
    expect(sizeMask(['########'])).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
  });
});

describe('enhanced slots belong to the hero skill that made them', () => {
  it("Cecilia's Instant Casting is green and 1 slot; Venom's Poison Coating is purple and 2; other heroes have none", () => {
    const p = profile('heroes: [{ id: cecilia, stars: 4 }, { id: venom, stars: 8 }, { id: lua, stars: 9, links: [poison_coating] }, { id: raven, stars: 1 }]');
    expect(enhancerOf(data, p, 'cecilia')).toEqual({ skill: 'Instant Casting', count: 1, color: '#22c55e', label: expect.stringMatching(/spells/) });
    expect(enhancerOf(data, p, 'venom')).toEqual({ skill: 'Poison Coating', count: 2, color: '#a78bfa', label: expect.stringMatching(/Poison/) });
    // A linked skill counts too.
    expect(enhancerOf(data, p, 'lua')?.skill).toBe('Poison Coating');
    expect(enhancerOf(data, p, 'raven')).toBeNull();
  });
});

describe('the item list', () => {
  it('sorts by name, by value (cheapest first, unknown last) and by rarity (common first)', () => {
    const e = [
      { name: 'b', value: 5, rarity: 'epic' },
      { name: 'a', value: null, rarity: 'common' },
      { name: 'c', value: 1, rarity: 'legendary' },
      { name: 'd', value: 5, rarity: 'common' },
    ];
    expect(sortEntries(e, 'name').map((x) => x.name)).toEqual(['a', 'b', 'c', 'd']);
    expect(sortEntries(e, 'value').map((x) => x.name)).toEqual(['c', 'b', 'd', 'a']);
    expect(sortEntries(e, 'rarity').map((x) => x.name)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('the Sort menu: rarity sorts common → legendary; its side menu shows one rarity only', () => {
    const { container } = render(<ItemBrowser data={data} supplyIds={new Set()} onPick={vi.fn()} onEdit={vi.fn()} />);
    const byName = new Map([...data.items.values()].map((i) => [i.name, i]));
    const rarities = () => [...container.querySelectorAll('.list-row')].map((r) => byName.get(r.querySelector('.name')!.textContent!)?.rarity);
    expect(container.textContent).not.toMatch(/Primal Flame/); // gear isn't listed
    fireEvent.click(screen.getByRole('button', { name: /^Sort:/ }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Rarity (common → legendary)' }));
    const order = rarities();
    expect(order[0]).toBe('common');
    expect(order.at(-1)).toBe('legendary');
    fireEvent.click(screen.getByRole('button', { name: /^Sort:/ }));
    fireEvent.mouseEnter(screen.getByRole('menuitemradio', { name: 'Rarity (common → legendary)' }).parentElement!);
    fireEvent.click(within(screen.getByRole('menu', { name: 'Rarity' })).getByRole('menuitemradio', { name: /Epic only/ }));
    expect(new Set(rarities())).toEqual(new Set(['epic']));
    expect(screen.getByRole('button', { name: 'Sort: Epic only' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Sort:/ }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Value (low → high)' }));
    const values = [...container.querySelectorAll('.list-row')].map((r) => r.querySelector('.small.muted')?.textContent);
    const known = values.filter((v) => v !== '?').map(Number);
    expect(known).toEqual([...known].sort((a, b) => a - b));
  });

  it('starting equipment has the same search and filters', () => {
    const p = profile('heroes: [{ id: erwen, stars: 9 }, { id: lua, stars: 9 }]\nactive_hero: erwen');
    const lo = buildLoadout(data, p, LayoutSchema.parse({ placements: [] }));
    const available = availableSupplies(lo);
    render(<ItemBrowser data={data} supplyIds={new Set()} onPick={vi.fn()} onEdit={vi.fn()} starting={{ heroName: 'Erwen', used: 0, capacity: 20, available, inBag: new Set(), onAdd: vi.fn() }} />);
    fireEvent.click(screen.getByRole('tab', { name: /Starting equipment/ }));
    const rows = () => screen.queryAllByRole('button').filter((b) => b.classList.contains('list-row'));
    expect(rows().length).toBe(available.length);
    const tag = available[0]!.item.tags[0]!;
    fireEvent.change(screen.getByLabelText('Tag'), { target: { value: tag } });
    expect(rows().length).toBe(available.filter((a) => a.item.tags.includes(tag)).length);
    fireEvent.change(screen.getByLabelText('Search starting equipment'), { target: { value: 'zzzz' } });
    expect(rows().length).toBe(0);
  });
});

describe('the Build tab', () => {
  const start = async (account = 'version: 4\nheroes: [{ id: erwen, stars: 9 }]\n', build = 'version: 4\nhero: erwen\nplacements: []\n') => {
    const store = browserStore(localStorage);
    await store.writeAccount(account);
    await store.writeBuild('bows', build);
    lastBuild.set('bows');
    render(<App store={store} />);
    await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
    return store;
  };
  const pick = (name: string) => {
    fireEvent.change(screen.getByLabelText('Search items'), { target: { value: name } });
    const row = [...document.querySelectorAll('.list-row')].find((r) => r.querySelector('.name')?.textContent === name)!;
    // As in a browser: a press, then the click.
    ptr(row, 'pointerdown', 0, 0);
    ptr(row, 'pointerup', 0, 0);
    fireEvent.click(row);
  };
  // The Build tab's bag (the Battle tab, kept mounted but hidden, shows the same build).
  const cellsOf = (name: string) => [...screen.getByRole('grid', { name: 'Backpack' }).querySelectorAll<HTMLElement>('.item-cell')].filter((c) => c.title.startsWith(name));

  it("clicking an item puts it straight in the first free spot and selects it; the Item box shows it once clicked in the bag; a click elsewhere in the box lets go", async () => {
    await start();
    pick('Rock');
    pick("Hunter's Bow");
    expect(cellsOf("Hunter's Bow").length).toBeGreaterThan(0);
    expect(cellsOf("Hunter's Bow")[0]!.className).toMatch(/selected/);
    // Just placed: its details don't open (user, 2026-12-14); clicking it in the bag shows them in the Item box.
    const box = () => screen.getByRole('region', { name: 'Item' });
    expect(within(box()).queryByRole('complementary', { name: 'Item details' })).toBeNull();
    fireEvent.click(cellsOf('Rock')[0]!);
    fireEvent.click(cellsOf("Hunter's Bow")[0]!);
    expect(within(box()).getByRole('complementary', { name: 'Item details' }).textContent).toMatch(/Hunter's Bow/);
    // Clicking the selected item again rotates it.
    const before = cellsOf("Hunter's Bow").map((c) => `${c.style.left},${c.style.top}`).join(' ');
    fireEvent.click(cellsOf("Hunter's Bow")[0]!);
    const after = cellsOf("Hunter's Bow").map((c) => `${c.style.left},${c.style.top}`).join(' ');
    expect(after).not.toBe(before);
    // A click on the box (not an item or a control) lets go of it.
    fireEvent.click(screen.getByText(/Arrows move it/));
    expect(cellsOf("Hunter's Bow")[0]!.className).not.toMatch(/selected/);
    expect(within(box()).queryByRole('complementary', { name: 'Item details' })).toBeNull();
  }, 30000);

  it('Item box: hover shows an item (bag or list) without clicking; a pin keeps one and compares it with what is hovered', async () => {
    await start();
    pick("Hunter's Bow");
    fireEvent.click(screen.getByText(/Arrows move it/)); // let go: nothing selected
    const box = () => screen.getByRole('region', { name: 'Item' });
    expect(within(box()).queryByRole('complementary')).toBeNull();
    expect(box().textContent).toMatch(/Hover over an item/);
    fireEvent.mouseEnter(cellsOf("Hunter's Bow")[0]!);
    expect(within(box()).getByRole('complementary', { name: 'Item details' }).textContent).toMatch(/Hunter's Bow/);
    fireEvent.click(within(box()).getByRole('button', { name: "Pin Hunter's Bow to compare" }));
    expect(within(box()).getByRole('complementary', { name: "Pinned: Hunter's Bow" })).toBeTruthy();
    // A row of the item list: its numbers on its own, beside the pinned one.
    fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'Rock' } });
    const row = [...document.querySelectorAll<HTMLElement>('.list-row')].find((r) => r.querySelector('.name')?.textContent === 'Rock')!;
    const rowName = 'Rock';
    fireEvent.mouseEnter(row);
    // List rows wait a moment before showing (tester, 2026-12-14: less in the way).
    await waitFor(() => expect(box().querySelector('.item-dock.compare')).toBeTruthy());
    const hovered = within(box()).getByRole('complementary', { name: 'Item details' });
    expect(hovered.textContent).toContain(rowName);
    expect(hovered.textContent).toMatch(/Not in the bag/);
    // Recipes under a chevron: what it makes, with the other parts and pictures (user, 2026-12-12).
    // Products opens on a click (tester, 2026-12-15).
    expect(within(hovered).queryByRole('list', { name: 'Makes' })).toBeNull();
    fireEvent.click(within(hovered).getByRole('button', { name: /^Products/ }));
    const makes = within(hovered).getByRole('list', { name: 'Makes' });
    expect(makes.textContent).toMatch(/Boulder/);
    expect(makes.querySelectorAll('.recipe-chip').length).toBeGreaterThan(5);
    // Headed "Products"; each row's arrow and product are kept together (user, 2026-12-12).
    expect(makes.previousElementSibling?.textContent).toMatch(/^Products \d+/);
    expect(makes.querySelectorAll('.recipe-product').length).toBe(makes.querySelectorAll('li').length);
    expect(hovered.querySelector('details.idr-recipes')!.hasAttribute('open')).toBe(true);
    fireEvent.click(within(box()).getByRole('button', { name: "Unpin Hunter's Bow" }));
    expect(within(box()).queryByRole('complementary', { name: /Pinned/ })).toBeNull();
  }, 30000);

  it("a recipe marks the part that isn't used up: the Anvil, except in Massive Hammer (owner, 2026-12-24)", async () => {
    await start('version: 4\nheroes: [{ id: bjorn, stars: 9 }]\n', 'version: 4\nhero: bjorn\nplacements: []\n');
    const recipe = (name: string) => {
      pick(name);
      fireEvent.click(screen.getByText(/Arrows move it/)); // let go: clicking a selected item turns it
      fireEvent.click(cellsOf(name)[0]!);
      return screen.getByRole('region', { name: 'Item' }).querySelector('[aria-label="Made from"]')?.textContent;
    };
    expect(recipe('Plate Helmet')).toBe('Made fromLeather Helmet+Anvilkept');
    expect(recipe('Massive Hammer')).toBe('Made fromPulverizing Hammer+Anvil');
  }, 30000);

  it('a clicked item stays in the Item box while the pointer passes over others; a click elsewhere lets go (user, 2026-12-12)', async () => {
    await start();
    pick('Rock');
    pick("Hunter's Bow");
    fireEvent.click(cellsOf('Rock')[0]!);
    fireEvent.click(cellsOf("Hunter's Bow")[0]!);
    const box = () => screen.getByRole('region', { name: 'Item' });
    const shown = () => within(box()).getByRole('complementary', { name: 'Item details' }).textContent;
    expect(shown()).toMatch(/Hunter's Bow/);
    // On the way to the box the pointer crosses the rock: the box keeps the bow.
    fireEvent.mouseEnter(cellsOf('Rock')[0]!);
    expect(shown()).toMatch(/Hunter's Bow/);
    expect(shown()).not.toMatch(/^Rock/);
    // A click inside the box (not a control) doesn't let go.
    fireEvent.click(within(box()).getByRole('complementary', { name: 'Item details' }));
    expect(cellsOf("Hunter's Bow")[0]!.className).toMatch(/selected/);
    // No ✕ (the box's chevron folds it); a click elsewhere lets go, then hovering previews again.
    expect(within(box()).queryByRole('button', { name: 'Close item details' })).toBeNull();
    fireEvent.click(screen.getByText(/Arrows move it/));
    expect(cellsOf("Hunter's Bow")[0]!.className).not.toMatch(/selected/);
    fireEvent.mouseEnter(cellsOf('Rock')[0]!);
    expect(shown()).toMatch(/Rock/);
  }, 30000);

  it('a chip in the Item box flashes that item in the bag; the box keeps showing what it showed (user, 2026-12-12)', async () => {
    // Friendly Dog's dot is on Hunter's Bow.
    await start('version: 4\nheroes: [{ id: erwen, stars: 9 }]\n', 'version: 4\nhero: erwen\nplacements: [{ id: "hunters_bow#1", item: hunters_bow, x: 0, y: 0 }, { id: "friendly_dog#1", item: friendly_dog, x: 1, y: 0 }]\n');
    const box = () => screen.getByRole('region', { name: 'Item' });
    const chips = () => [...box().querySelectorAll<HTMLButtonElement>('button.idr-chip-btn')];
    let chip: HTMLButtonElement | undefined;
    for (const name of ['Friendly Dog', "Hunter's Bow"]) {
      fireEvent.click(cellsOf(name)[0]!);
      chip = chips()[0];
      if (chip) break;
    }
    expect(chip).toBeTruthy();
    const before = within(box()).getByRole('complementary', { name: 'Item details' }).textContent;
    const target = chip!.textContent!.replace(/ #\d+$/, '');
    fireEvent.click(chip!);
    expect(cellsOf(target).every((c) => c.className.includes('flash'))).toBe(true);
    expect(within(box()).getByRole('complementary', { name: 'Item details' }).textContent).toBe(before);
  }, 30000);

  it('on wide screens the Item box only shows while an item is shown, floating over the left column (user, 2026-12-13)', async () => {
    const mm = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes('min-width: 1481px'), media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
    try {
      await start();
      expect(screen.queryByRole('region', { name: 'Item' })).toBeNull();
      pick("Hunter's Bow");
      // Just placed: no Item box (user, 2026-12-14); hovering it opens it, over the left side.
      expect(screen.queryByRole('region', { name: 'Item' })).toBeNull();
      fireEvent.mouseEnter(cellsOf("Hunter's Bow")[0]!);
      const box = await screen.findByRole('region', { name: 'Item' });
      expect(box.closest('.item-float')).toBeTruthy();
      expect(document.querySelector('.build-setup')!.contains(box)).toBe(false);
      expect(document.querySelector('.build-bag')!.contains(box)).toBe(false);
      // Pets over Skins over Skill links in the left column; Gear in its own row under the left column and the bag
      // (user, 2026-12-13); no Checks box, a pill beside the build value.
      const order = [...document.querySelectorAll('.build-setup [data-tour]')].map((e) => e.getAttribute('data-tour')).filter((t) => /^battle\.(skins|links|pets|gear)$/.test(t!));
      expect(order).toEqual(['battle.pets', 'battle.skins', 'battle.links']);
      expect(document.querySelector('.main.build > .build-gear [data-tour="battle.gear"]')).toBeTruthy();
      expect(document.querySelector('.build-value + .checks-wrap .checks-pill')).toBeTruthy();
    } finally {
      window.matchMedia = mm;
    }
  }, 30000);

  it("says so for five seconds when an item doesn't fit anywhere, turned or not", async () => {
    await start();
    fireEvent.change(screen.getByLabelText('Bag size'), { target: { value: 'x26' } });
    for (let i = 0; i < 30; i++) pick('Rock');
    expect(screen.getByText(/No room for Rock in the bag/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/No room for Rock in the bag/)).toBeNull(), { timeout: 6500 });
  }, 30000);

  it('drag an item to the storage box, back into the bag, and into the bin', async () => {
    const store = await start();
    pick("Hunter's Bow");
    const bow = () => cellsOf("Hunter's Bow")[0]!;
    const storage = () => screen.getByRole('region', { name: 'Storage' });
    const bag = () => screen.getByRole('grid', { name: 'Backpack' });
    // Pick up, move, let go (jsdom: the element under the pointer is the event's target).
    const drag = (from: Element | undefined, to: Element, x = 10, y = 10, what = '') => {
      expect(from, `nothing to drag: ${what}`).toBeTruthy();
      ptr(from!, 'pointerdown', 5, 5);
      ptr(to, 'pointermove', x, y);
      ptr(to, 'pointerup', x, y);
    };
    drag(bow(), storage(), 10, 10, 'bow to storage');
    expect(cellsOf("Hunter's Bow")).toHaveLength(0);
    const stored = () => document.querySelector<HTMLElement>('.stored-item')!;
    expect(stored().title).toMatch(/Hunter's Bow \(in storage\)/);
    // Its details work in the storage too (its numbers on its own).
    fireEvent.mouseEnter(stored());
    expect(within(screen.getByRole('complementary', { name: 'Item details' })).getByText(/In the storage/)).toBeTruthy();
    drag(stored(), bag(), 40 * 3 + 5, 40 * 2 + 5, 'stored to bag');
    expect(cellsOf("Hunter's Bow").length).toBeGreaterThan(0);
    expect(document.querySelector('.stored-item')).toBeNull();
    // Dropped outside the Bag box: removed (no bin any more).
    drag(bow(), screen.getByRole('region', { name: 'Items' }), 10, 10, 'bow out of the box');
    expect(cellsOf("Hunter's Bow")).toHaveLength(0);
    // Saving keeps what's stored.
    pick('Rock');
    drag(cellsOf('Rock')[0], storage(), 10, 10, 'rock to storage');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Save "bows"?' })).getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect(parse((await store.readBuild('bows'))!).storage?.[0]?.item).toBe('rock'));
  }, 30000);

  it('no bin; the storage box is beside the bag, as tall as it; dropping inside the Bag box off the bag keeps the item', async () => {
    await start();
    expect(screen.queryByRole('region', { name: 'Bin' })).toBeNull();
    const grid = screen.getByRole('grid', { name: 'Backpack' });
    const storage = screen.getByRole('region', { name: 'Storage' });
    // As tall as the bag's own 6 rows (not the border around it), level with them.
    expect(storage.style.height).toBe('240px');
    expect(storage.style.marginTop).toBe('40px');
    expect(grid.style.height).toBe('320px');
    pick("Hunter's Bow");
    const cell = cellsOf("Hunter's Bow")[0]!;
    ptr(cell, 'pointerdown', 5, 5);
    // While it's held, the item lists say they remove it.
    ptr(document.body, 'pointermove', 30, 30);
    expect(screen.getByText('Remove item')).toBeTruthy();
    const status = document.querySelector('.bag-status')!;
    ptr(status, 'pointermove', 10, 10);
    ptr(status, 'pointerup', 10, 10);
    expect(cellsOf("Hunter's Bow").length).toBeGreaterThan(0);
  }, 30000);

  it('starting equipment in use is listed first, marked, and can be taken out', async () => {
    await start();
    fireEvent.click(screen.getByRole('tab', { name: /Starting equipment/ }));
    const first = () => document.querySelector<HTMLElement>('[aria-label="Search starting equipment"]')!.closest('div')!.parentElement!.querySelector('.list .list-row')!;
    const name = first().querySelector('.name')!.textContent!;
    const last = [...document.querySelectorAll<HTMLElement>('.list .list-row:not(.blocked)')].at(-1)!;
    const lastName = last.querySelector('.name')!.textContent!;
    fireEvent.click(last);
    expect(screen.getByLabelText('In use').textContent).toMatch(lastName);
    expect(first().querySelector('.name')!.textContent).toBe(lastName);
    expect(first().textContent).toMatch(/in use/);
    fireEvent.click(screen.getByRole('button', { name: `Take ${lastName} out of the bag` }));
    expect(screen.getByLabelText('In use').textContent).toMatch(/nothing yet/);
    expect(name).toBeTruthy();
  }, 30000);

  it("the Build tab has no Stats box; whose bag the Bag box edits is chosen in the Bag box", async () => {
    await start();
    expect(screen.queryByRole('region', { name: 'Stats' })).toBeNull();
    expect(document.querySelector('.topbar [aria-label="Whose build"]')).toBeNull();
  }, 30000);

  it('the bag size list is the hero class\'s', async () => {
    await start();
    const sizes = [...(screen.getByLabelText('Bag size') as HTMLSelectElement).options].map((o) => o.textContent);
    expect(sizes).toEqual(['Full (48)', 'x38', 'x32', 'x26']);
    fireEvent.change(screen.getByLabelText('Bag size'), { target: { value: 'x32' } });
    expect(screen.getByRole('grid', { name: 'Backpack' }).querySelectorAll('.cell.on')).toHaveLength(32);
  }, 30000);

  it('the Battle tab: Arena, Raid or Chapter; my bag and the opponent side by side, each with its setup', async () => {
    await start();
    goTo('Battle', 'Chapters');
    const me = screen.getByRole('region', { name: 'You' });
    expect(within(me).getByLabelText('Your build')).toBeTruthy();
    expect(within(me).getByRole('grid', { name: 'Backpack' })).toBeTruthy();
    // The setup as pictures; empty groups (no blessings, auras …) share one line.
    expect(within(me).getByText('Gear')).toBeTruthy();
    expect(within(me).getByText(/^No .*blessings.*auras$/)).toBeTruthy();
    expect(within(me).getByText('Detailed stats')).toBeTruthy();
    // Chapter (Chapters in the sidebar): the chapter's enemies aren't known yet (red), a stand-in is fought.
    expect(currentPage()).toBe('Battle');
    expect(screen.queryByRole('tablist', { name: 'Kind of battle' })).toBeNull();
    const opp = () => screen.getByRole('region', { name: 'Opponent' });
    expect(within(opp()).getByText(/Chapter 1's enemies aren't known yet/)).toBeTruthy();
    fireEvent.change(within(opp()).getByLabelText('Chapter'), { target: { value: '35' } });
    expect(within(opp()).getByText(/same enemies as chapter 10/)).toBeTruthy();
    expect(within(opp()).getAllByTitle(/^Round \d.*not known yet/).length).toBe(5); // 35 is a Boss Rush: 5 bosses
    expect(within(opp()).getByText(/of 225/)).toBeTruthy();
    // A normal chapter: 12 waves in 3 lines of 4, the boss at the end of each line; a wave chip picks the enemy.
    fireEvent.change(within(opp()).getByLabelText('Chapter'), { target: { value: '112' } });
    expect(within(opp()).getByText(/same enemies as chapter 12/)).toBeTruthy();
    expect(within(opp()).getAllByLabelText(/^Line \d$/).length).toBe(3);
    expect(within(opp()).getAllByTitle(/\(boss\)/).map((c) => c.textContent)).toEqual(['4 👑', '8 👑', '12 👑']);
    fireEvent.click(within(opp()).getByTitle(/^Round 8 /));
    expect((within(opp()).getByLabelText('Chapter enemy') as HTMLSelectElement).value).toBe('8');
    fireEvent.change(within(opp()).getByLabelText('Chapter'), { target: { value: '176' } });
    expect(within(opp()).getByText(/same enemies as chapter 151/)).toBeTruthy();
    // Arena: builds only, side by side.
    goTo('Battle', 'Arena');
    fireEvent.change(within(opp()).getByLabelText('Opponent build'), { target: { value: 'b:bows' } });
    await waitFor(() => expect(within(opp()).getByRole('grid', { name: 'Backpack' })).toBeTruthy());
    expect(within(opp()).queryByLabelText('Enemy')).toBeNull();
    // Detailed stats opens both sides' in the Fight box's place, bags and setups still there (tester, 2026-10-20 and 2026-12-28).
    const statsBox = () => document.querySelector('.battle-stats');
    const fightPlace = () => screen.getByRole('region', { name: 'Fight', hidden: true }).closest('.battle-fight-place') as HTMLElement;
    expect(statsBox()).toBeNull();
    expect(fightPlace().hidden).toBe(false);
    fireEvent.click(within(opp()).getByRole('button', { name: 'Detailed stats' }));
    expect(statsBox()!.querySelectorAll('[aria-label="Calculated stats"]')).toHaveLength(2);
    expect(fightPlace().hidden).toBe(true);
    for (const side of [me, opp()]) {
      expect(within(side).getByRole('grid', { name: 'Backpack' })).toBeTruthy();
      expect(within(side).getByRole('button', { name: 'Detailed stats' }).getAttribute('aria-pressed')).toBe('true');
    }
    fireEvent.click(screen.getByRole('button', { name: 'Back to the fight' }));
    expect(statsBox()).toBeNull();
    expect(fightPlace().hidden).toBe(false);
    // Raid: the boss.
    goTo('Battle', 'Raid');
    expect(screen.getByRole('region', { name: 'Raid boss' }).textContent).toMatch(/Sealed Manticore/);
    // Its bag: every weapon and tool once with its picture, a tool it has twice with a count.
    const bossChips = [...screen.getByRole('region', { name: 'Raid boss' }).querySelectorAll('.chip')];
    expect(bossChips.map((c) => c.textContent)).toEqual(['Rampaging Claw1s, Powerful ×4', 'Chilling Claw1s, Powerful ×2', "Fiend's HeartPowerful ×7", "Fiend's Left Wing", "Fiend's Right Wing", 'Blue Torch×2', 'Fiend Shackles×2']);
    expect(bossChips.every((c) => c.querySelector('img'))).toBe(true);
    expect(screen.getByRole('region', { name: 'Fight' })).toBeTruthy();
    // The Build tab has no battle box any more.
    goTo('Build');
    expect(screen.queryByRole('button', { name: /Run battle/ })).toBeNull();
  }, 30000);

  it('items moved in the Battle tab are a try-out: Keep puts them in the build, Undo forgets them', async () => {
    const store = browserStore(localStorage);
    await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }]\n');
    await store.writeBuild('bows', "version: 4\nhero: erwen\nplacements: [{ id: b1, item: hunters_bow, x: 0, y: 0 }]\n");
    lastBuild.set('bows');
    render(<App store={store} />);
    await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
    goTo('Battle');
    const me = () => screen.getByRole('region', { name: 'You' });
    const bag = () => within(me()).getByRole('grid', { name: 'Backpack' });
    const cell = () => bag().querySelector<HTMLElement>('.item-cell')!;
    const before = cell().style.left;
    ptr(cell(), 'pointerdown', 5, 5);
    ptr(bag(), 'pointermove', 40 * 5 + 5, 40 * 3 + 5);
    ptr(bag(), 'pointerup', 40 * 5 + 5, 40 * 3 + 5);
    expect(cell().style.left).not.toBe(before);
    expect(within(me()).getByText(/not in your build yet/)).toBeTruthy();
    fireEvent.click(within(me()).getByRole('button', { name: 'Undo' }));
    expect(cell().style.left).toBe(before);
    ptr(cell(), 'pointerdown', 5, 5);
    ptr(bag(), 'pointermove', 40 * 5 + 5, 40 * 3 + 5);
    ptr(bag(), 'pointerup', 40 * 5 + 5, 40 * 3 + 5);
    fireEvent.click(within(me()).getByRole('button', { name: 'Keep it' }));
    // Kept: the open build changed (not saved yet).
    expect(screen.getByText(/Kept the new arrangement in "bows"/)).toBeTruthy();
    goTo('Build');
    expect(screen.getByText(/● unsaved/)).toBeTruthy();
  }, 30000);
});
