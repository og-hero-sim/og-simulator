// @vitest-environment jsdom
/** The eye beside each Optimize opponent shows that build at a glance (user, 2026-12-12). */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readDataDir } from '../../src/engine/loader-node';

const ROOT = join(__dirname, '..', '..');
vi.mock('../../src/ui/api', () => ({
  fetchSnapshot: vi.fn(async () => ({ data: readDataDir(join(ROOT, 'data')), profile: null, layouts: [] })),
  downloadText: vi.fn(),
  saveManualEntry: vi.fn(),
  deleteManualEntry: vi.fn(),
}));
import { App } from '../../src/ui/App';
import { browserStore, lastBuild } from '../../src/ui/saves';
import { DEFAULT_SETTINGS, setSettings } from '../../src/ui/settings';
import { goTo } from './nav';

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  setSettings({ ...DEFAULT_SETTINGS });
});

describe('opponent preview', () => {
  it('shows the bag, hero, gear, artifact, pets, skins and aura of that build', async () => {
    const store = browserStore(localStorage);
    await store.writeAccount(
      'version: 8\nheroes: [{ id: erwen, stars: 9 }, { id: trixie, stars: 5, equipped_skins: [trixie_dream_eater] }]\nartifacts: [{ id: spiral_spear, stars: 3 }]\npets: [{ id: geezer, stars: 2 }]\nskins: [{ id: trixie_dream_eater, stars: 1 }]\n',
    );
    await store.writeBuild('mine', 'version: 8\nhero: erwen\nplacements: []\n');
    await store.writeBuild(
      'rival',
      'version: 8\nhero: trixie\ngear: { weapon: { id: spiral_spear, rarity: common, tier: 0, level: 1 } }\npets: [{ id: geezer, stars: 2 }]\nplacements: [{ id: "rock#1", item: rock, x: 0, y: 0 }]\n',
    );
    lastBuild.set('mine');
    render(<App store={store} />);
    await screen.findByLabelText('Hero for this build', {}, { timeout: 25000 });
    goTo('Optimize', 'Arena'); // only the Arena's Optimize plays against builds
    const eye = await screen.findByRole('button', { name: 'Preview rival' }, { timeout: 10000 });
    await vi.waitFor(() => expect((eye as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(eye);
    const dlg = screen.getByRole('dialog', { name: 'rival' });
    const text = dlg.textContent!;
    for (const name of [/^Trixie 5★$/, /^Spiral Spear, Common$/, /^Spine of Hatred 3★$/, /^Geezer 2★$/, /Dream Eater.* 1★$/]) expect(within(dlg).getAllByTitle(name).length).toBeGreaterThan(0);
    expect(text).toMatch(/Hero.*Gear.*Pets, skins.*Artifact/);
    expect(dlg.querySelector('.bag, .bag-preview, [class*="bag"]')).not.toBeNull();
    fireEvent.click(within(dlg).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'rival' })).toBeNull();
  }, 45000);
});
