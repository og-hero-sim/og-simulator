// @vitest-environment jsdom
/** The Battle page: an opponent edited in place, artifacts shown, blessings with their own unit (suggestions, 2026-12-24). */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadGameDataFromDir, readDataDir } from '../../src/engine/loader-node';
import { type EnemyBuild, ProfileSchema } from '../../src/engine/model';

const ROOT = join(__dirname, '..', '..');
vi.mock('../../src/ui/api', () => ({
  fetchSnapshot: vi.fn(async () => ({ data: readDataDir(join(ROOT, 'data')), profile: null, layouts: [] })),
  downloadText: vi.fn(),
  saveManualEntry: vi.fn(),
  deleteManualEntry: vi.fn(),
}));
import { App } from '../../src/ui/App';
import { SideSummary } from '../../src/ui/components/SideSummary';
import { browserStore, lastBuild } from '../../src/ui/saves';
import { DEFAULT_SETTINGS, setSettings } from '../../src/ui/settings';
import { blessingValue } from '../../src/ui/state/blessingText';
import { editProfile, gearOutside, pickHero, placeAllGear, swapGear } from '../../src/ui/state/opponentEdit';
import { goTo } from './nav';

const data = loadGameDataFromDir(join(ROOT, 'data')).data;
const profile = (over: Record<string, unknown> = {}) => ProfileSchema.parse({ basic_stats: { hp: '1M', atk: '100K', initial_block: 0 }, heroes: [{ id: 'erwen', stars: 9 }], active_hero: 'erwen', ...over });
const gear = (id: string) => ({ id, rarity: 'mythic', tier: 0, level: 1 });

const realMatchMedia = window.matchMedia;
afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
});
beforeEach(() => {
  localStorage.clear();
  setSettings({ ...DEFAULT_SETTINGS });
});

describe('blessing values', () => {
  it('have the unit the data gives them: %, seconds or none', () => {
    const units = { pct: '%', seconds: 's', flat: '' };
    for (const b of data.blessings.values()) expect(blessingValue(data, { id: b.id, value: 4 }), b.id).toBe(`4${units[b.unit]}`);
    expect(blessingValue(data, { id: 'rose_parting_rose', value: -4 })).toBe('-4');
    expect(blessingValue(data, { id: 'raven_outlaw_tactics', value: 0.5 })).toBe('0.5s');
  });

  it('show that way on the Battle page', () => {
    const p = profile({ heroes: [{ id: 'rose', stars: 9, blessings: { level: 1, equipped: [{ id: 'rose_parting_rose', rarity: 'legendary', value: -4 }] } }], active_hero: 'rose' });
    render(<SideSummary data={data} profile={p} heroId="rose" />);
    expect(screen.getByText(data.blessings.get('rose_parting_rose')!.name).parentElement!.textContent).toMatch(/-4$/);
  });
});

describe('the weapon artifact on the Battle page', () => {
  const show = (artifacts: unknown[]) => render(<SideSummary data={data} profile={profile({ gear: { weapon: gear('spiral_spear') }, artifacts })} heroId="erwen" />);
  it('shows its name and stars', () => {
    show([{ id: 'spiral_spear', stars: 3 }]);
    expect(screen.getByText('Spine of Hatred').parentElement!.textContent).toContain('3★');
  });
  it('shows "-" when it is not owned', () => {
    show([]);
    expect(screen.getByText('Spine of Hatred').parentElement!.textContent).toMatch(/-$/);
  });
});

describe('opponent edits', () => {
  const foe = (over: Record<string, unknown> = {}): EnemyBuild => ({ profile: profile(over), placements: [] });

  it('a gear piece goes into the bag, takes the old one\'s place, and leaves when cleared', () => {
    const one = swapGear(data, editProfile(foe(), (p) => void (p.gear.shield = gear('celestial_shield') as never)), null, 'celestial_shield');
    expect(one.placements.map((x) => x.item)).toEqual(['celestial_shield']);
    expect(gearOutside(data, one)).toEqual([]);
    expect(swapGear(data, one, 'celestial_shield', null).placements).toEqual([]);
  });

  it('gear with no room is kept in storage and reported, and placed once there is room', () => {
    const none = { mask: Array.from({ length: 48 }, () => 0) } as EnemyBuild['bag'];
    const full = swapGear(data, { ...foe({ gear: { shield: gear('celestial_shield') } }), bag: none }, null, 'celestial_shield');
    expect(full.placements).toEqual([]);
    expect(full.storage?.map((x) => x.item)).toEqual(['celestial_shield']);
    expect(gearOutside(data, full)).toEqual(['celestial_shield']);
    const placed = placeAllGear(data, { ...full, bag: undefined });
    expect(placed.placements.map((x) => x.item)).toEqual(['celestial_shield']);
    expect(placed.storage).toBeUndefined();
  });

  it('any hero can be picked, and pet stars stay when the pet is taken out', () => {
    const b = pickHero(data, foe(), 'trixie');
    expect(b.profile.active_hero).toBe('trixie');
    expect(b.profile.heroes.map((h) => h.id)).toEqual(['erwen', 'trixie']);
    const pet = editProfile(b, (p) => void p.pets.push({ id: 'geezer', stars: 4, active: true }));
    expect(editProfile(pet, (p) => void (p.pets = [])).profile.owned_pets).toEqual([{ id: 'geezer', stars: 4 }]);
  });
});

async function arena() {
  const store = browserStore(localStorage);
  await store.writeAccount('version: 11\nheroes: [{ id: erwen, stars: 9 }]\nowned_pets: [{ id: geezer, stars: 2 }]\n');
  await store.writeBuild('mine', 'version: 11\nhero: erwen\nplacements: []\n');
  await store.writeBuild('rival', 'version: 11\nhero: erwen\npets: [{ id: geezer }]\nplacements: [{ id: "rock#1", item: rock, x: 0, y: 0 }]\n');
  lastBuild.set('mine');
  render(<App store={store} />);
  return store;
}

describe('editing the opponent on the Battle page', () => {
  it("changes its pet's stars and gear without touching my account or its saved build", async () => {
    const store = await arena();
    await screen.findByLabelText('Hero for this build', {}, { timeout: 25000 });
    goTo('Battle', 'Arena');
    const before = await store.readAccount();
    fireEvent.change(screen.getByLabelText('Opponent build'), { target: { value: 'b:rival' } });
    const group = async (name: string) => within(await screen.findByRole('group', { name }));
    fireEvent.click((await group('Opponent pets')).getAllByRole('listitem')[0]!);
    if (!screen.queryByRole('radiogroup', { name: 'Pet stars' })) fireEvent.click(screen.getByRole('option', { name: 'Geezer' }));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Pet stars' })).getByRole('radio', { name: '5★' }));
    (await group('Opponent pets')).getByRole('listitem', { name: 'Pet 1: Geezer 5★' });
    fireEvent.keyDown(window, { key: 'Escape' });

    // One click puts the weapon in the slot and in its bag, and shows its artifact.
    fireEvent.click((await group('Opponent gear')).getAllByRole('listitem')[0]!);
    fireEvent.click(screen.getByRole('option', { name: 'Spiral Spear' }));
    (await group('Opponent gear')).getByRole('listitem', { name: /Spiral Spear/ });
    expect(screen.queryByText(/Not in its bag/)).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click((await group('Opponent artifact')).getByRole('listitem'));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Spine of Hatred stars' })).getByRole('radio', { name: '4★' }));
    (await group('Opponent artifact')).getByRole('listitem', { name: 'Spine of Hatred 4★' });
    expect(await store.readAccount()).toEqual(before);
  }, 45000);

  it('a saved build picked as the opponent is at max stars while Max everything is on, like my side (a player, 2027-01-02)', async () => {
    setSettings({ maxEverything: true });
    await arena();
    await screen.findByLabelText('Hero for this build', {}, { timeout: 25000 });
    goTo('Battle', 'Arena');
    fireEvent.change(screen.getByLabelText('Opponent build'), { target: { value: 'b:rival' } });
    expect(within(await screen.findByRole('group', { name: 'Opponent pets' })).getByRole('listitem', { name: 'Pet 1: Geezer 6★' })).toBeTruthy();
  }, 45000);

  it('on a phone, the opponent’s Edit shows its bag, not an empty page', async () => {
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => {}, removeEventListener: () => {} })) as never;
    await arena();
    await screen.findByRole('button', { name: /Next:/ }, { timeout: 25000 });
    const steps = async () => within(await waitFor(() => document.querySelector<HTMLElement>('nav.steps') ?? Promise.reject(new Error('no steps')), { timeout: 25000 }));
    fireEvent.click(screen.getByRole('button', { name: 'Menu' })); // the menu
    goTo('Battle', 'Arena');
    fireEvent.click((await steps()).getByRole('button', { name: /Opponent/ }));
    fireEvent.change(screen.getByLabelText('Opponent build'), { target: { value: 'new' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit the opponent on the Build page' }));
    expect((await steps()).getByRole('button', { name: /Items & bag/ }).className).toContain('active');
    screen.getByRole('radio', { name: '⚔ New opponent', checked: true });
  }, 45000);
});
