// @vitest-environment jsdom
/** The second list of player suggestions of 2026-12-28: clearing the storage, quest ticks, costs, typed-over stats, switches on the Battle page, messages. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadGameDataFromDir, readDataDir } from '../../src/engine/loader-node';
import { goTo } from './nav';

const ROOT = join(__dirname, '..', '..');
vi.mock('../../src/ui/api', () => ({
  fetchSnapshot: vi.fn(async () => ({ data: readDataDir(join(ROOT, 'data')), profile: null, layouts: [] })),
  downloadText: vi.fn(),
  saveManualEntry: vi.fn(),
  deleteManualEntry: vi.fn(),
}));
import { App } from '../../src/ui/App';
import { switchKey, withSwitched } from '../../src/ui/battleSwitches';
import { fitCols } from '../../src/ui/fitCols';
import { browserStore, lastBuild } from '../../src/ui/saves';
import { DEFAULT_SETTINGS, setSettings } from '../../src/ui/settings';
import { loadProfile } from '../../src/engine/loader';
import { SAVE_VERSION } from '../../src/engine/saves';

const data = loadGameDataFromDir(join(ROOT, 'data')).data;
const hadMedia = window.matchMedia;
afterEach(() => {
  cleanup();
  window.matchMedia = hadMedia;
  setSettings({ ...DEFAULT_SETTINGS });
});
beforeEach(() => localStorage.clear());
const phone = () => {
  window.matchMedia = ((q: string) => ({ matches: q.includes('max-width: 820px'), media: q, addEventListener: () => {}, removeEventListener: () => {} })) as never;
};

const SKIN = [...data.skins.values()].find((s) => !s.enemy_only && s.skill && s.quest_check?.type === 'run')!.id;
async function start(build = 'placements: [{ id: b1, item: hunters_bow, x: 0, y: 0 }]\nstorage: [{ id: s1, item: rock, x: 0, y: 0 }]\n') {
  const store = browserStore(localStorage);
  await store.writeAccount(`version: ${SAVE_VERSION}\nheroes: [{ id: erwen, stars: 9 }]\npets: [{ id: geezer, stars: 2 }]\nskins: [{ id: ${SKIN}, stars: 1 }]\n`);
  await store.writeBuild('bows', `version: ${SAVE_VERSION}\nhero: erwen\npets: [{ id: geezer, active: true }]\nskins: [{ id: ${SKIN} }]\n${build}`);
  lastBuild.set('bows');
  render(<App store={store} />);
  await screen.findByLabelText('Hero for this build', {}, { timeout: 15000 });
  return store;
}
const inBag = () => new Set([...document.querySelectorAll('.build-bag .bag .item-cell')].map((c) => c.getAttribute('data-id') ?? c.className)).size;
const stored = () => document.querySelectorAll('.stored-item').length;

describe('Clear all', () => {
  const ask = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    return within(screen.getByRole('dialog', { name: 'Clear the bag?' }));
  };
  it('leaves the storage unless its box is ticked; one undo brings both back', async () => {
    await start();
    let d = ask();
    const box = d.getByRole('checkbox', { name: /Clear the storage too/ }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(d.getByRole('button', { name: 'Clear all' }));
    expect(inBag()).toBe(0);
    expect(stored()).toBeGreaterThan(0);
    // An empty bag: the storage is all there is to clear, so it's ticked.
    d = ask();
    expect((d.getByRole('checkbox', { name: /Clear the storage too/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(d.getByRole('button', { name: 'Clear all' }));
    expect(stored()).toBe(0);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await waitFor(() => expect(stored()).toBeGreaterThan(0));
  }, 30000);
});

describe('a skin on the Build page', () => {
  it("has its quest's tick on the picture", async () => {
    await start();
    const tick = screen.getByRole('switch', { name: new RegExp(`${data.skins.get(SKIN)!.name}.*quest done`) });
    expect(tick.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(tick);
    await waitFor(() => expect(screen.getByRole('switch', { name: /quest done/ }).getAttribute('aria-checked')).toBe('true'));
  }, 30000);
});

describe('item costs', () => {
  it('show with the coin and are remembered', async () => {
    await start();
    const coin = screen.getByRole('switch', { name: 'Show costs' });
    expect(coin.getAttribute('aria-checked')).toBe('false');
    expect(document.querySelector('.items-box .cost')).toBeNull();
    fireEvent.click(coin);
    const rows = [...document.querySelectorAll('.items-box .list-row')];
    expect(rows.length).toBeGreaterThan(20);
    expect(rows.every((r) => /^(\d+|\?)$/.test(r.querySelector('.cost')!.textContent!))).toBe(true);
    expect(JSON.parse(localStorage.getItem('og-sim/settings')!).shopCosts).toBe(true);
  }, 30000);

  it('a whole class still fits when each picture has a strip for its cost', () => {
    for (const [w, h] of [[740, 645], [472, 438], [344, 506]] as const) {
      const cols = fitCols(98, w, h, true);
      const side = (w - 10 - (cols - 1) * 4) / cols;
      expect(Math.ceil(98 / cols) * (side * 0.82 + 15 + 4) + 6).toBeLessThanOrEqual(h);
    }
  });
});

describe('phones', () => {
  it('have no number keys on the items, and buying one shows its details', async () => {
    phone();
    await start('placements: []\n');
    fireEvent.click(within(document.querySelector('nav.steps') as HTMLElement).getByRole('button', { name: /Items & bag/ }));
    expect(document.querySelector('.items-box .hotkey')).toBeNull();
    expect(document.querySelector('.items-box')!.textContent).not.toMatch(/press its number|Ctrl/);
    fireEvent.click([...document.querySelectorAll('.items-box .list-row')].find((r) => (r.getAttribute('title') ?? r.textContent)!.includes('Arbalest'))!);
    await waitFor(() => expect(document.querySelector('.item-dock')?.textContent).toContain('Arbalest'));
  }, 30000);
});

describe('the Stats tab', () => {
  const haste = () => screen.getByLabelText('Item Haste') as HTMLInputElement;
  const cooldown = () => within(screen.getByRole('table', { name: 'Items with these stats' })).getAllByRole('row')[1]!.children[2]!.textContent;
  it('changes the numbers until it is reverted, and never the save', async () => {
    const store = await start();
    // The app saves the account in its own layout a moment after it opens: compare from there on.
    await waitFor(async () => expect(await store.readAccount()).toContain('equipped_skins'), { timeout: 5000 });
    const saved = `${await store.readBuild('bows')}${await store.readAccount()}`;
    fireEvent.click(screen.getByRole('tab', { name: 'Stats' }));
    const before = cooldown();
    fireEvent.change(haste(), { target: { value: '100' } });
    await waitFor(() => expect(cooldown()).not.toBe(before));
    expect(parseFloat(cooldown()!)).toBeLessThan(parseFloat(before!));
    // It isn't an unsaved change of the build.
    expect(document.querySelector('.picker-button')!.textContent).not.toMatch(/unsaved/);
    expect(JSON.stringify(localStorage)).not.toContain('item_haste');
    // The fights use it, and say so.
    goTo('Battle', 'Raid');
    const me = within(screen.getByRole('region', { name: 'You' }));
    fireEvent.click(within(me.getByText('1 test stat').parentElement!).getByRole('button', { name: 'Revert' }));
    goTo('Build');
    fireEvent.click(screen.getByRole('tab', { name: 'Stats' }));
    expect(haste().value).toBe('0');
    expect(cooldown()).toBe(before);
    expect(`${await store.readBuild('bows')}${await store.readAccount()}`).toBe(saved);
  }, 30000);
});

describe('switches on the Battle page', () => {
  it("pets are the build's own switch; a skin only sits out the fights there", async () => {
    await start();
    goTo('Battle', 'Arena');
    const me = within(screen.getByRole('region', { name: 'You' }));
    const skin = data.skins.get(SKIN)!.name;
    fireEvent.click(me.getByRole('switch', { name: `${skin} in the fights here` }));
    expect(me.getByText(/for the fights here only/)).toBeTruthy();
    fireEvent.click(me.getByRole('switch', { name: 'Geezer on' }));
    await waitFor(() => expect(me.getByRole('switch', { name: 'Geezer on' }).getAttribute('aria-checked')).toBe('false'));
    expect(me.getByRole('switch', { name: `${skin} in the fights here` }).getAttribute('aria-checked')).toBe('false');
    goTo('Build');
    expect(screen.getByRole('switch', { name: /Geezer/ }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('switch', { name: new RegExp(`${skin}.*quest`) })).toBeTruthy();
    goTo('Battle', 'Arena');
    fireEvent.click(me.getByRole('button', { name: 'Undo' }));
    expect(me.getByRole('switch', { name: `${skin} in the fights here` }).getAttribute('aria-checked')).toBe('true');
  }, 30000);

  it('an artifact is left out, or counts at 0★ when it is not owned', () => {
    const p = loadProfile({ path: 'p', text: 'basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: erwen, stars: 9 }]\nactive_hero: erwen\ngear: { weapon: { id: spiral_spear, rarity: mythic, tier: 0 } }\nartifacts: [{ id: spiral_spear, stars: 3 }]\nauras: [{ id: ' + [...data.auras.keys()][0] + ', stars: 1 }]' }, data).profile!;
    const flip = new Set([switchKey.artifact('spiral_spear')]);
    expect(withSwitched(p, flip).artifacts).toEqual([]);
    expect(withSwitched({ ...p, artifacts: [] }, flip).artifacts).toEqual([{ id: 'spiral_spear', stars: 0 }]);
    expect(withSwitched(p, new Set([switchKey.aura(p.auras[0]!.id)])).auras).toEqual([]);
    expect(withSwitched(p, new Set())).toBe(p);
  });
});

describe('messages', () => {
  it('show at the top right, or where Settings says', async () => {
    await start();
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await waitFor(() => expect(document.querySelector('.message-toast.at-top-right')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Where messages show' })).getByRole('radio', { name: 'Bottom right' }));
    expect(document.querySelector('.message-toast.at-bottom-right')).toBeTruthy();
  }, 30000);
});
