// @vitest-environment jsdom
/** The third list of player suggestions of 2026-12-28 (22 points). The pets in screenshots are in tests/engine/screenshot-pets.test.ts. */
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadGameDataFromDir, readDataDir } from '../../src/engine/loader-node';

const ROOT = join(__dirname, '..', '..');
vi.mock('../../src/ui/api', () => ({
  fetchSnapshot: vi.fn(async () => ({ data: readDataDir(join(ROOT, 'data')), profile: null, layouts: [] })),
  downloadText: vi.fn(),
  saveManualEntry: vi.fn(),
  deleteManualEntry: vi.fn(),
}));
import { switchKey, withSwitched } from '../../src/ui/battleSwitches';
import { App } from '../../src/ui/App';
import { BuildPicker } from '../../src/ui/components/BuildPicker';
import { MaxFoeButton } from '../../src/ui/components/MaxFoe';
import { ProfileEditor } from '../../src/ui/components/ProfileEditor';
import { maxBlessing } from '../../src/ui/components/SetupEditors';
import { buildContentNames } from '../../src/ui/state/buildContents';
import { isMaxed } from '../../src/ui/state/maxAll';
import { petsFromScreenshot } from '../../src/ui/state/layoutOps';
import { skinSkillText } from '../../src/ui/state/skinText';
import { assetUrl, navIcon } from '../../src/ui/assets';
import { beginDrag, DragLayer, dragState, turnPoint, useDragLook } from '../../src/ui/drag';
import { browserStore, lastBuild } from '../../src/ui/saves';
import { usualPlaces } from '../../src/ui/arrange';
import { DEFAULT_SETTINGS, setSettings } from '../../src/ui/settings';
import { loadProfile } from '../../src/engine/loader';
import type { Profile } from '../../src/engine/model';
import { DATA, readPng } from '../screenshot-helpers';

const data = loadGameDataFromDir(join(ROOT, 'data')).data;
const profileWith = (yaml: string) => loadProfile({ path: 'p.yaml', text: `basic_stats: { atk: 1M, hp: 1M, initial_block: 1K }\n${yaml}` }, data).profile!;
const hadMedia = window.matchMedia;
afterEach(() => {
  cleanup();
  window.matchMedia = hadMedia;
  setSettings({ ...DEFAULT_SETTINGS });
});
beforeEach(() => localStorage.clear());

const GEAR = 'gear: { weapon: { id: spiral_spear, rarity: legendary, tier: 0, level: 0 }, shield: null, rings: [], gloves: [] }\n';
async function start(more = '') {
  const store = browserStore(localStorage);
  await store.writeAccount('version: 13\nheroes: [{ id: erwen, stars: 9, blessings: { level: 9, equipped: [{ id: healing_power_enhance, rarity: rare, value: 5 }] } }]\npets: [{ id: geezer, stars: 2 }]\n');
  await store.writeBuild('bows', `version: 13\nhero: erwen\npets: [{ id: geezer, active: true }]\n${more}placements: [{ id: b1, item: hunters_bow, x: 0, y: 0 }]\n`);
  lastBuild.set('bows');
  render(<App store={store} />);
  await screen.findByLabelText('Hero for this build', {}, { timeout: 15000 });
}

describe('a skin says what it does at its stars', () => {
  const skins = [...data.skins.values()].filter((s) => s.skill?.at_stars);
  it('at 0★ it reads as the game writes it, and every number has six levels', () => {
    expect(skins.length).toBeGreaterThan(10);
    for (const s of skins) {
      expect(skinSkillText(s, 0), s.id).toBe(s.skill!.reward);
      for (const v of s.skill!.at_stars!.values) expect(v, s.id).toHaveLength(6);
      for (let n = 1; n <= 5; n++) expect(skinSkillText(s, n), `${s.id} ${n}★`).not.toMatch(/[{}?]/);
    }
  });
  it('agrees with the items a skin puts in the bag, and with the player’s example (Cool Splash Meow Mage)', () => {
    for (const s of skins.filter((x) => x.spawns.length))
      for (let n = 0; n <= 5; n++) {
        const count = s.spawns.filter((x) => n >= x.stars).reduce((a, x) => a + x.count, 0);
        expect(skinSkillText(s, n), `${s.id} ${n}★`).toContain(String(count));
      }
    const meow = skins.find((s) => s.id.includes('meow'))!;
    expect(skinSkillText(meow, 0)).toContain('3 Coin');
    expect(skinSkillText(meow, 5)).toContain('15 Coin');
  });
});

describe('turning an item', () => {
  const ptr = (el: Element, type: string, x: number, y: number) => act(() => void el.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }), { pointerId: 1 })));
  it('held near its edge, the spot under the pointer stays the same spot of the item', () => {
    const cellsFor = (r: number) => (r % 180 === 0 ? [{ x: 0, y: 0 }, { x: 1, y: 0 }] : [{ x: 0, y: 0 }, { x: 0, y: 1 }]);
    function Bag() {
      useDragLook('t', (d) => ({ cells: cellsFor(d.rotation), color: 'red', sprite: null }));
      return <div data-testid="item" onPointerDown={(e) => beginDrag(e, { kind: 'placed', id: 'x', item: 'x', rotation: 0, grab: 0, inCell: { x: 0.1, y: 0.8 }, scope: 't' })} />;
    }
    render(<><Bag /><DragLayer /></>);
    ptr(screen.getByTestId('item'), 'pointerdown', 100, 100);
    ptr(screen.getByTestId('item'), 'pointermove', 120, 120);
    const turn = () => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' })));
    turn();
    // The top left corner of a cell goes to its top right: 0.8 down becomes 0.2 from the left, 0.1 in stays 0.1 down.
    expect(dragState()!.inCell.x).toBeCloseTo(0.2);
    expect(dragState()!.inCell.y).toBeCloseTo(0.1);
    turn();
    turn();
    turn();
    expect(dragState()!.inCell.x).toBeCloseTo(0.1);
    expect(dragState()!.inCell.y).toBeCloseTo(0.8);
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
  });
  it('is one swing round one point', () => {
    // A 1 × 2 item turned round its own centre: the point is that centre.
    expect(turnPoint({ x: 5, y: 5 }, { x: 5, y: 5 }, 90).y).toBeCloseTo(5);
    // Its centre goes from right of the point to under it.
    const p = turnPoint({ x: 1, y: 0 }, { x: 0, y: 1 }, 90);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(0);
  });
});

describe('Build page', () => {
  it('the bag buttons are pictures with a name', async () => {
    await start();
    for (const name of ['Import', 'Export', 'New build', 'Bag → screenshot', 'Clear all']) {
      const b = screen.getByRole('button', { name });
      expect(b.textContent).toBe('');
      expect(b.querySelector('img, svg'), name).toBeTruthy();
      expect(b.title).toContain(name);
    }
  }, 30000);

  it('each blessing has its own trash can', async () => {
    await start();
    fireEvent.click(screen.getAllByRole('button', { name: 'Blessings' })[0]!);
    const name = data.blessings.get('healing_power_enhance')!.name;
    fireEvent.click(screen.getByRole('button', { name: `Remove ${name}` }));
    expect(screen.queryByRole('button', { name: `Remove ${name}` })).toBeNull();
  }, 30000);
});

it('the best a blessing can be is the top of its highest rarity', () => {
  for (const b of data.blessings.values()) {
    const best = maxBlessing(b);
    if (!best) continue;
    const v = b.values[best.rarity]!;
    expect(best.value, b.id).toBe('value' in v ? v.value : v.max);
  }
  expect(maxBlessing({ values: { rare: { min: 1, max: 2 }, mythic: { min: 5, max: 9 } } })).toEqual({ rarity: 'mythic', value: 9 });
});

describe('finding a saved build by what is in it', () => {
  const text = `version: 13\nhero: erwen\npets: [{ id: geezer, active: true }]\n${GEAR}placements: [{ id: a, item: primal_flame, x: 0, y: 0 }]\n`;
  it('reads its gear, items and pets', () => {
    expect(buildContentNames(text, data)).toEqual(expect.arrayContaining(['Spiral Spear', 'Primal Flame', 'Geezer']));
    expect(buildContentNames('not a build: [', data)).toEqual([]);
  });
  it('by name, and by short names', () => {
    render(<BuildPicker builds={['one', 'two']} active="one" dirty={false} contents={{ one: ['Steak'], two: ['Primal Flame', 'Geezer'] }} onLoad={vi.fn()} onSave={vi.fn()} onDelete={vi.fn()} onNew={vi.fn()} makeCode={vi.fn() as never} onImportCode={vi.fn() as never} />);
    fireEvent.click(document.querySelector('.picker-button, [aria-haspopup="listbox"]')!);
    const find = (q: string) => {
      fireEvent.change(screen.getByPlaceholderText(/^Search by name/), { target: { value: q } });
      return [...document.querySelectorAll('.picker-name')].map((b) => b.textContent);
    };
    for (const q of ['primal', 'pf', 'geez']) expect(find(q).some((t) => t!.startsWith('two')), q).toBe(true);
    for (const q of ['primal', 'pf', 'geez']) expect(find(q).some((t) => t!.startsWith('one')), q).toBe(false);
    // The row says what it was found by.
    expect(find('pf').join()).toContain('Primal Flame');
  });
});

describe('Profile', () => {
  it('a slip onto "-" and back keeps the hero as it was', () => {
    let p = profileWith('heroes: [{ id: erwen, stars: 4, links: [], skin: null, blessings: { level: 9, equipped: [{ id: healing_power_enhance, rarity: rare, value: 5 }] } }]\n');
    const props = () => ({ data, profile: p, issues: [], loadoutIssues: [], onChange: (n: Profile) => void (p = n) });
    const view = render(<ProfileEditor {...props()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Erwen' }));
    const pick = (value: string) => {
      fireEvent.change(screen.getByLabelText('Erwen stars'), { target: { value } });
      view.rerender(<ProfileEditor {...props()} />);
    };
    pick('');
    expect(p.heroes).toEqual([]);
    pick('5');
    expect(p.heroes[0]).toMatchObject({ id: 'erwen', stars: 5, blessings: { equipped: [{ id: 'healing_power_enhance' }] } });
  });
  it("Max Everything for the opponent's profile, and back", () => {
    const own = profileWith('heroes: [{ id: erwen, stars: 4, links: [], skin: null }]\n');
    let p = own;
    const el = () => <MaxFoeButton data={data} profile={p} onChange={(n) => void (p = n)} />;
    const view = render(el());
    fireEvent.click(screen.getByRole('button', { name: 'Max Everything' }));
    expect(isMaxed(data, p)).toBe(true);
    view.rerender(el());
    fireEvent.click(screen.getByRole('button', { name: 'Undo max' }));
    expect(p.heroes).toEqual(own.heroes);
    expect(p.owned_pets).toEqual(own.owned_pets);
  });
});

describe('pets read from a screenshot', () => {
  const cost = (id: string) => ({ a: 1, b: 2, c: 3 })[id]!;
  const mine = { pets: [], owned_pets: [{ id: 'a', stars: 3 }, { id: 'b', stars: 1 }] } as Pick<Profile, 'pets' | 'owned_pets'>;
  it('keep my stars, unless the screenshot needs more', () => {
    const r = petsFromScreenshot(mine, [{ id: 'a', stars: 1, active: true }, { id: 'b', stars: 2, active: true }], cost, 5);
    expect(r.pets).toEqual([{ id: 'a', stars: 3, active: true }, { id: 'b', stars: 2, active: true }]);
    expect(r.raised).toEqual(['b']);
  });
  it('are on only as long as the pet points last', () => {
    const r = petsFromScreenshot(mine, ['a', 'b', 'c'].map((id) => ({ id, stars: 0, active: true })), cost, 5);
    expect(r.pets.map((p) => p.active)).toEqual([true, true, false]);
  });
});

it('every hero skill has a picture, and Double Up has its own icon', () => {
  for (const h of data.heroes.values()) for (const k of h.skills) if (k.icon) expect(assetUrl(k.icon), `${h.id} ${k.id}`).toBeTruthy();
  for (const f of ['spirit_affinity', 'chasing_arrow', 'gigantization', 'flesh_burst']) expect(assetUrl(`images/skills/${f}.png`), f).toBeTruthy();
  expect(navIcon('double_up')).toBeTruthy();
});

it('the Double Up icon is only its two figures, with nothing around or behind them (owner, 2026-12-29)', () => {
  const { width, height, data: px } = readPng(join(DATA, 'images/modes/double_up.png'));
  const seen = new Set<string>();
  for (let i = 0; i < width * height; i++) if (px[i * 4 + 3]) seen.add([...px.slice(i * 4, i * 4 + 3)].join());
  // The light figure and the purple one; the frame was red, the background nearly black.
  expect([...seen].sort()).toEqual(['190,146,224', '238,222,250']);
});

it('opens with the boxes where the player put them last time, not empty (owner, 2026-12-29)', async () => {
  window.matchMedia = ((q: string) => ({ matches: q.includes('min-width'), media: q, addEventListener: () => {}, removeEventListener: () => {} })) as never;
  setSettings({ arrangement: usualPlaces() });
  await start();
  await waitFor(() => expect(document.querySelector('.main.build.arranged')).toBeTruthy());
  await waitFor(() => expect((document.querySelector('.build-items') as HTMLElement).style.left).not.toBe(''));
});
