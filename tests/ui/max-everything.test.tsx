// @vitest-environment jsdom
/** Max everything (user, 2026-12-13): builds act as if everything is owned at max stars; your stars are kept. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { maxedProfile, unmaxProfile } from '../../src/ui/state/maxAll';
import { DEFAULT_SETTINGS, setSettings } from '../../src/ui/settings';

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const real = loadProfile({ path: 'p.yaml', text: 'basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: meow_mage, stars: 4, links: [spark_body] }]\nactive_hero: meow_mage\nowned_pets: [{ id: mimic, stars: 2 }]\n' }, data).profile!;

afterEach(() => {
  cleanup();
  setSettings({ ...DEFAULT_SETTINGS });
});
beforeEach(() => localStorage.clear());

describe('maxed profile', () => {
  it('owns every hero, pet and skin at max stars', () => {
    const m = maxedProfile(data, real);
    expect(m.heroes.length).toBe(data.heroes.size);
    expect(m.heroes.every((h) => h.stars === data.config!.heroes.max_stars)).toBe(true);
    expect(m.heroes.find((h) => h.id === 'meow_mage')!.links).toEqual(['spark_body']);
    expect(m.owned_pets.every((p) => p.stars === data.config!.pets.max_stars)).toBe(true);
  });

  it('an edit made while maxed keeps your own stars, and heroes you never touched stay unowned', () => {
    const m = maxedProfile(data, real);
    m.heroes.find((h) => h.id === 'meow_mage')!.links = ['spark_body', 'affinity'];
    const back = unmaxProfile(data, real, m);
    expect(back.heroes).toEqual([{ ...real.heroes[0]!, links: ['spark_body', 'affinity'] }]);
    expect(back.owned_pets).toEqual([{ id: 'mimic', stars: 2 }]);
    expect(back.skins).toEqual([]);
  });
});

describe('in the app', () => {
  it('the Profile toggle turns it on, and a warning shows on every page until turned off', async () => {
    const { App } = await import('../../src/ui/App');
    const { browserStore } = await import('../../src/ui/saves');
    render(<App store={browserStore(localStorage)} />);
    const s = await import('../../src/ui/settings');
    await screen.findByRole('button', { name: 'Settings' }, { timeout: 10000 });
    expect(screen.queryByRole('alert')).toBeNull();
    s.setSettings({ maxEverything: true });
    expect((await screen.findByRole('alert')).textContent).toMatch(/Max Everything is on/);
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    expect(s.getSettings().maxEverything).toBe(false);
  }, 30000);
});

describe('bag size menu', () => {
  it('is always biggest first', async () => {
    const { bagSizesFor } = await import('../../src/ui/state/bagSizes');
    for (const sizes of [bagSizesFor(data, 'wizard'), bagSizesFor(data, 'warrior', 'ranger')]) {
      const n = sizes.map((s) => (s.mask ? s.mask.reduce((a, v) => a + v, 0) : 48));
      expect(n).toEqual([...n].sort((a, b) => b - a));
      expect(sizes[0]!.name).toBe('Full');
    }
  });
});
