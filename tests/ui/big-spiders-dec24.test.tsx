// @vitest-environment jsdom
/** Picking how many big spiders are already hatched, in the pet's box, and the warning on the Build page (owner, 2026-12-24). */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir, readDataDir } from '../../src/engine/loader-node';
import type { Profile } from '../../src/engine/model';

const ROOT = join(__dirname, '..', '..');
vi.mock('../../src/ui/api', () => ({
  fetchSnapshot: vi.fn(async () => ({ data: readDataDir(join(ROOT, 'data')), profile: null, layouts: [] })),
  downloadText: vi.fn(),
  saveManualEntry: vi.fn(),
  deleteManualEntry: vi.fn(),
}));
import { App } from '../../src/ui/App';
import { PetsEditor } from '../../src/ui/components/SetupEditors';
import { browserStore, lastBuild } from '../../src/ui/saves';
import { DEFAULT_SETTINGS, setSettings } from '../../src/ui/settings';
import { goTo } from './nav';

const data = loadGameDataFromDir(join(ROOT, 'data')).data;
const LABEL = 'Large Venomous Spiders already hatched';
afterEach(() => {
  cleanup();
  setSettings({ ...DEFAULT_SETTINGS });
});
beforeEach(() => localStorage.clear());

function Host({ stars, compact, onChange }: { stars: number; compact: boolean; onChange: (p: Profile) => void }) {
  const [p, setP] = useState(
    () => loadProfile({ path: 'p.yaml', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: raven, stars: 8 }]\nactive_hero: raven\npets: [{ id: venomous_spider, stars: ${stars}, active: true }]\n` }, data).profile!,
  );
  return (
    <PetsEditor
      data={data}
      profile={p}
      compact={compact}
      update={(fn) =>
        setP((old) => {
          const c = structuredClone(old);
          fn(c);
          onChange(c);
          return c;
        })
      }
    />
  );
}

describe('already hatched big spiders', () => {
  it.each([true, false])("0 to 8 in the pet's box (compact: %s), saved with the pet; another pet doesn't get them", (compact) => {
    let last: Profile | null = null;
    render(<Host stars={1} compact={compact} onChange={(p) => (last = p)} />);
    if (compact) fireEvent.click(within(screen.getByRole('list', { name: 'Pet slots' })).getByRole('listitem', { name: /^Pet 1:/ }));
    const row = screen.getByRole('radiogroup', { name: LABEL });
    expect(within(row).getAllByRole('radio').map((b) => b.textContent)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8']);
    fireEvent.click(within(row).getByRole('radio', { name: '3' }));
    expect(last!.pets[0]).toMatchObject({ id: 'venomous_spider', kept: 3 });
    expect(within(row).getByRole('radio', { name: '3' }).getAttribute('aria-checked')).toBe('true');
    if (!compact) return;
    fireEvent.click(screen.getByRole('option', { name: 'Butterfly' }));
    expect(last!.pets[0]).toEqual({ id: 'butterfly', stars: 0, active: true });
    expect(screen.queryByRole('radiogroup', { name: LABEL })).toBeNull();
  });

  it('not offered before 1★ (no Hefty Egg Sack yet)', () => {
    render(<Host stars={0} compact onChange={() => {}} />);
    fireEvent.click(within(screen.getByRole('list', { name: 'Pet slots' })).getByRole('listitem', { name: /^Pet 1:/ }));
    expect(screen.queryByRole('radiogroup', { name: LABEL })).toBeNull();
  });
});

describe('on the Build page', () => {
  it('puts them in the bag, and warns above the round number in Chapters but not in the Arena', async () => {
    const store = browserStore(localStorage);
    await store.writeAccount('version: 12\nheroes: [{ id: erwen, stars: 9 }]\npets: [{ id: venomous_spider, stars: 1 }]\n');
    await store.writeBuild('b', 'version: 12\nhero: erwen\npets: [{ id: venomous_spider, active: true, kept: 3 }]\nplacements: []\nbattle: { mode: stage, chapter: { number: 30, play: sandbox, fight: 3 } }\n');
    lastBuild.set('b');
    render(<App store={store} />);
    await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
    await waitFor(() => expect(document.querySelectorAll('.bag .item-cell[title^="Large Venomous Spider"]').length).toBeGreaterThan(0));
    const text = /4 Large Venomous Spiders.*by round 3 you can have 3/;
    fireEvent.click(screen.getByRole('button', { name: 'Show Checks' }));
    await waitFor(() => expect(screen.queryByText(text)).toBeTruthy());
    goTo('Build', 'Arena');
    if (screen.queryByRole('button', { name: 'Show Checks' })) fireEvent.click(screen.getByRole('button', { name: 'Show Checks' }));
    await waitFor(() => expect(screen.queryByText(text)).toBeNull());
    expect(screen.getByRole('button', { name: 'Hide Checks' })).toBeTruthy();
  }, 30000);

  it("switching the pet off from its tile takes out this round's sacks and keeps the hatched spiders", async () => {
    const store = browserStore(localStorage);
    await store.writeAccount('version: 12\nheroes: [{ id: erwen, stars: 9 }]\npets: [{ id: venomous_spider, stars: 1 }]\n');
    await store.writeBuild('b', 'version: 12\nhero: erwen\npets: [{ id: venomous_spider, active: true, kept: 3 }]\nplacements: []\n');
    lastBuild.set('b');
    render(<App store={store} />);
    await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
    const has = (name: string) => document.querySelectorAll(`.bag .item-cell[title^="${name}"]`).length > 0;
    await waitFor(() => expect(has('Hefty Egg Sack') && has('Venomous Spider Egg Sack')).toBe(true));
    fireEvent.click(screen.getByRole('switch', { name: 'Activate Venomous Spider' }));
    await waitFor(() => expect(has('Hefty Egg Sack') || has('Venomous Spider Egg Sack')).toBe(false));
    expect(has('Large Venomous Spider')).toBe(true);
  }, 30000);
});
