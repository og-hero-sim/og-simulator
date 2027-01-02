// @vitest-environment jsdom
/** The weapon's artifact in the Item box (user, 2026-12-12): name, stars, main stat, and its 0★ and 4★ lines. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gearStats } from '../../src/engine/accountStats';
import { loadGameDataFromDir, readDataDir } from '../../src/engine/loader-node';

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

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  setSettings({ ...DEFAULT_SETTINGS });
});
const start = async (stars: number | null, weapon = 'rarity: common, tier: 0') => {
  const store = browserStore(localStorage);
  await store.writeAccount(`version: 11\nheroes: [{ id: erwen, stars: 9 }]\n${stars === null ? '' : `artifacts: [{ id: spiral_spear, stars: ${stars} }]\n`}`);
  await store.writeBuild('b', `version: 8\nhero: erwen\ngear: { weapon: { id: spiral_spear, ${weapon}, level: 1 } }\nplacements: [{ id: "spiral_spear#1", item: spiral_spear, x: 0, y: 0 }]\n`);
  lastBuild.set('b');
  render(<App store={store} />);
  await screen.findByLabelText('Hero for this build', {}, { timeout: 25000 });
};
const show = () => {
  const cell = [...screen.getByRole('grid', { name: 'Backpack' }).querySelectorAll<HTMLElement>('.item-cell')].find((c) => c.title.startsWith('Spiral Spear'))!;
  fireEvent.click(cell);
  return within(screen.getByRole('region', { name: 'Item' })).getByRole('region', { name: 'Artifact' });
};

describe('the artifact in the Item box', () => {
  it('2★: name, stars, main stat at 2★, the 0★ line on and the 4★ line greyed', async () => {
    await start(2);
    const art = show();
    expect(art.textContent).toMatch(/Spine of Hatred/);
    expect(art.textContent).toMatch(/2★/);
    expect(art.textContent).toMatch(/All DMG Reduction\s*\+31%/);
    const lines = [...art.querySelectorAll('li')];
    expect(lines).toHaveLength(2);
    expect(lines[0]!.textContent).toMatch(/^0★ Spiral Spear \[L\] Grade effect consumes 1 fewer Spike/);
    expect(lines[0]!.className).not.toMatch(/locked/);
    expect(lines[1]!.textContent).toMatch(/^4★ Whenever my Item triggers Spike, it triggers that effect an additional 1 times/);
    expect(lines[1]!.className).toMatch(/idr-art-locked/);
  }, 45000);

  it('4★: both lines on', async () => {
    await start(4);
    const lines = [...show().querySelectorAll('li')];
    expect(lines.every((l) => !l.className.includes('locked'))).toBe(true);
  }, 45000);

  it('not owned ("-"): greyed with a lock, no main stat, every line greyed (user, 2026-12-13)', async () => {
    await start(null);
    const art = show();
    expect(art.className).toMatch(/not-owned/);
    expect(art.textContent).toMatch(/not owned/);
    expect(art.textContent).not.toMatch(/\+25%/);
    expect(art.querySelector('.lock-pic')).not.toBeNull();
    expect([...art.querySelectorAll('li')].every((l) => l.className.includes('idr-art-locked'))).toBe(true);
  }, 45000);

  it("the weapon's own stat is there too, its value right behind its name (Discord suggestion, 2027-01-02)", async () => {
    await start(2, 'rarity: mythic, tier: 1');
    show();
    const gives = screen.getByRole('region', { name: 'Item' }).querySelector('.item-drawer > .idr-gives')!;
    expect(gives.textContent).toBe('ATK +25%Spike DMG +35%All DMG +55%');
  }, 45000);
});

describe('what a piece adds to my stats', () => {
  const data = loadGameDataFromDir(join(ROOT, 'data')).data;
  const of = (id: string, rarity: 'common' | 'epic' | 'mythic', tier = 0) => gearStats(data.config!, data.gear.get(id)!, { id, rarity, tier, level: 1 }).map((g) => `${g.label} +${g.amount}%`);
  it("has a weapon's bonus stat at its rarity and tier, and nothing while that has to be typed in", () => {
    expect(of('staff_of_vitality', 'mythic')).toContain('All DMG Reduction +50%');
    expect(of('staff_of_vitality', 'common')).toEqual([]);
  });
  it('adds up the lines of one stat, as the stats do', () => {
    expect(of('natures_ring', 'mythic')).toEqual(['ATK +25%']);
  });
});
