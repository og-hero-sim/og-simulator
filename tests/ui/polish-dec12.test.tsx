// @vitest-environment jsdom
/** New-player polish (user, 2026-12-12): my stats in the Battle tab's "You" box, plain-language checks. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema, type Profile, ProfileSchema } from '../../src/engine/model';
import { validateLoadout } from '../../src/engine/validate';
import { BattleTab } from '../../src/ui/components/BattleTab';
import { SideSummary } from '../../src/ui/components/SideSummary';
import { APP_TOUR } from '../../src/ui/components/Tour';

afterEach(cleanup);
beforeEach(() => localStorage.clear());
const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const profile = loadProfile({ path: 'p.yaml', text: 'basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: raven, stars: 3 }]\nactive_hero: raven\n' }, data).profile!;

function battleTab(onStatsChange?: (p: Profile) => void) {
  const layout = { ...LayoutSchema.parse({ placements: [] }), placements: [], storage: [] };
  render(
    <BattleTab
      data={data}
      layout={layout}
      profile={profile}
      layoutName=""
      builds={[]}
      battle={{ mode: 'arena', seed: 1, runs: 1 }}
      onChange={vi.fn()}
      myBuild={vi.fn()}
      layoutAsBuild={vi.fn()}
      onEditEnemy={vi.fn()} onEditMine={vi.fn()}
      onOpenBuild={vi.fn()}
      onKeep={vi.fn()}
      onStatsChange={onStatsChange}
    />,
  );
}

describe('my stats in the Battle tab', () => {
  it('the "You" box edits HP / ATK / Block in its stat tiles, shown once', () => {
    const onStats = vi.fn();
    battleTab(onStats);
    const box = document.querySelector<HTMLElement>('[data-tour="battle.stats"]')!;
    // Tiles with the game's icons, no "Your stats" heading or Type in / Calculate (user, 2026-12-12).
    expect(box.closest('.side-summary-cards')).toBeTruthy();
    expect(screen.queryByText('Your stats')).toBeNull();
    expect(screen.queryByRole('radio', { name: /Calculate/ })).toBeNull();
    expect((within(box).getByLabelText('HP') as HTMLInputElement).value).toBe('1M');
    fireEvent.change(within(box).getByLabelText('HP'), { target: { value: '4.2M' } });
    expect((onStats.mock.calls[0]![0] as Profile).basic_stats.hp).toBe('4.2M');
    const you = screen.getByRole('region', { name: 'You' });
    expect(within(you).getAllByLabelText('HP')).toHaveLength(1);
  });

  it('without an editor (the opponent\'s side) the summary still lists the stats', () => {
    render(<SideSummary data={data} profile={profile} heroId="raven" />);
    // As tiles with the game's icons (user 2026-12-12: pictures, not text lines).
    const tiles = [...document.querySelectorAll('.stat-tile')].map((t) => t.textContent);
    expect(tiles).toEqual(['HP1M', 'ATK100K', 'Block0']);
  });

  it('the tour shows the stats step in the Battle tab, and Profile starts with the heroes', () => {
    const stats = APP_TOUR.find((s) => s.target === 'battle.stats')!;
    expect(stats.tab).toBe('battle');
    expect(APP_TOUR.some((s) => s.target === 'profile.stats')).toBe(false);
    expect(APP_TOUR.find((s) => s.tab === 'profile')!.target).toBe('profile.heroes');
  });
});

describe('checks in plain words', () => {
  it('no hero, a hero not owned: say where to fix it, without file or field names', () => {
    const none = validateLoadout(buildLoadout(data, ProfileSchema.parse({ basic_stats: { hp: '1M', atk: '1K', initial_block: 0 } }), LayoutSchema.parse({ placements: [] })));
    const noHero = none.find((i) => i.code === 'no_hero')!;
    expect(noHero.message).toBe('No hero chosen: pick one in the Hero box.');
    const p = ProfileSchema.parse({ basic_stats: { hp: '1M', atk: '1K', initial_block: 0 }, active_hero: 'raven' });
    const notOwned = validateLoadout(buildLoadout(data, p, LayoutSchema.parse({ placements: [] }))).find((i) => i.code === 'hero_not_owned')!;
    expect(notOwned.message).toMatch(/tick them in the Profile tab/);
    for (const i of [noHero, notOwned]) expect(i.message).not.toMatch(/active_hero|layout|profile\.yaml/);
  });
});

describe('Gear box: S weapon bonus stat', () => {
  it('a known value shows as the stat itself, with no "known for …" note (user, 2026-12-12)', async () => {
    const { GearEditor } = await import('../../src/ui/components/GearEditor');
    const p = loadProfile({ path: 'p.yaml', text: 'basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\ngear:\n  weapon: { id: everfrozen, rarity: legendary, tier: 0 }\n' }, data).profile!;
    render(<GearEditor data={data} profile={p} update={vi.fn()} loadout={buildLoadout(data, p, LayoutSchema.parse({ placements: [] }))} />);
    const input = screen.getByLabelText(/bonus as shown in game/) as HTMLInputElement;
    expect(input.value).not.toBe('');
    expect(document.body.textContent).not.toMatch(/known for/);
  });
});

describe('theme', () => {
  it('dark by default; the Light theme setting switches the page, and old saved settings still load', async () => {
    const { DEFAULT_SETTINGS, getSettings, setSettings } = await import('../../src/ui/settings');
    expect(DEFAULT_SETTINGS.lightTheme).toBe(false);
    setSettings({ ...DEFAULT_SETTINGS });
    expect(document.documentElement.dataset.theme).toBeUndefined();
    setSettings({ lightTheme: true });
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(JSON.parse(localStorage.getItem('og-sim/settings')!).lightTheme).toBe(true);
    setSettings({ lightTheme: false });
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(getSettings().lightTheme).toBe(false);
  });
});

describe('Profile: hero cards and pictures (user, 2026-12-12)', () => {
  it('heroes are cards, 4 to a row, in the same order; a card shows its name and stars and opens a popup over a dimmed page', async () => {
    const { ProfileEditor } = await import('../../src/ui/components/ProfileEditor');
    const onChange = vi.fn();
    const { container } = render(<ProfileEditor data={data} profile={profile} issues={[]} loadoutIssues={[]} onChange={onChange} />);
    const tiles = [...container.querySelectorAll<HTMLElement>('[data-tour="profile.heroes"] .hero-tile')];
    const byClass = ['warrior', 'ranger', 'wizard'].flatMap((c) => [...data.heroes.values()].filter((h) => h.class === c).map((h) => `Open ${h.name}`));
    expect(tiles.map((t) => t.querySelector('.hero-open')!.getAttribute('aria-label'))).toEqual(byClass);
    const raven = screen.getByRole('button', { name: 'Open Raven' });
    const card = raven.closest('.hero-tile')!;
    expect(card.querySelector('.hero-name')!.textContent).toBe('Raven');
    // The stars are picked right on the card, like a pet's (Discord suggestion, 2027-01-02).
    const stars = card.querySelector('select')!;
    expect(stars.value).toBe('3');
    fireEvent.change(stars, { target: { value: '5' } });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onChange.mock.lastCall![0].heroes.find((h: { id: string }) => h.id === 'raven').stars).toBe(5);
    // The owner named the fan kit portraits (2026-12-12); Bjorn and Erwen's come from the wiki. Every hero has one.
    expect([...data.heroes.values()].filter((h) => !h.icon).map((h) => h.id)).toEqual([]);
    expect(card.querySelector('img')).toBeTruthy();
    // Clicking anywhere on the card (the picture too) opens the popup with the hero's settings.
    fireEvent.click(raven);
    const pop = screen.getByRole('dialog', { name: 'Raven' });
    expect(pop.closest('.dialog-backdrop')).toBeTruthy();
    expect(within(pop).getByLabelText('Raven stars')).toBeTruthy();
    // Skill links are picked on the Build page only (Discord suggestion, 2026-12-27).
    expect(within(pop).queryByText('Skill links')).toBeNull();
    fireEvent.change(within(pop).getByLabelText('Raven stars'), { target: { value: '5' } });
    expect((onChange.mock.calls[0]![0] as Profile).heroes.find((h) => h.id === 'raven')!.stars).toBe(5);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Raven' })).toBeNull();
    // A hero I don't own: dimmed card, "not owned", and the popup offers to own it.
    fireEvent.click(screen.getByRole('button', { name: 'Open Bjorn' }));
    fireEvent.change(within(screen.getByRole('dialog', { name: 'Bjorn' })).getByLabelText('Bjorn stars'), { target: { value: '0' } });
    expect((onChange.mock.calls.at(-1)![0] as Profile).heroes.some((h) => h.id === 'bjorn')).toBe(true);
  });

  it('pets, skins and auras show their fan kit picture beside the name; every icon in the data exists', async () => {
    const { assetUrl } = await import('../../src/ui/assets');
    const all = [...data.heroes.values(), ...data.pets.values(), ...data.skins.values(), ...data.auras.values()].filter((e) => e.icon);
    expect(all.length).toBeGreaterThan(30);
    for (const e of all) expect(assetUrl(e.icon), `${e.id}: ${e.icon}`).not.toBe('');
    for (const p of data.pets.values()) expect(p.icon, p.id).toBeTruthy();
    // Skin pictures the fan kit lacks come from the wiki (2026-12-12).
    for (const id of ['bjorn_little_valcan', 'cecilia_arua_raven', 'erwen_romantic_date', 'venom_missha_karlstein', 'rebecca_red_sun']) expect(assetUrl(data.skins.get(id)!.icon), id).not.toBe('');
    const { ProfileEditor } = await import('../../src/ui/components/ProfileEditor');
    const { container } = render(<ProfileEditor data={data} profile={profile} issues={[]} loadoutIssues={[]} onChange={vi.fn()} />);
    expect(container.querySelectorAll('[data-tour="profile.pets"] img.pic').length).toBe(data.pets.size);
    expect(container.querySelectorAll('[data-tour="profile.auras"] img.pic').length).toBe(data.auras.size);
    // A pet, skin or aura I don't own reads "-", not "not owned" (user, 2026-12-12).
    const unowned = [...data.pets.values()].find((pt) => !profile.owned_pets.some((o) => o.id === pt.id))!;
    const sel = screen.getByLabelText(`${unowned.name} stars`) as HTMLSelectElement;
    expect(sel.value).toBe('');
    expect(sel.selectedOptions[0]!.textContent).toBe('-');
    expect(container.textContent).not.toMatch(/not owned/);
  });
});
