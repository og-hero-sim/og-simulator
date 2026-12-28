// @vitest-environment jsdom
/** Community nicknames in item search, and a Settings switch for abbreviations + nicknames (user, 2026-12-12). */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { browserEntries, EMPTY_FILTER, filterEntries, nameMatches } from '../../src/ui/state/browser';
import { getSettings, setSettings } from '../../src/ui/settings';

const data = loadGameDataFromDir(join(__dirname, '../..', 'data')).data;
const entries = browserEntries(data);
const find = (q: string, abbrev = true) => filterEntries(entries, { ...EMPTY_FILTER, text: q }, new Set(), abbrev).map((e) => e.name);

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  setSettings({ abbrevSearch: true });
});

describe('nicknames from the community glossary', () => {
  it.each([
    ['BBB', 'Shadow Hunter'],
    ['big black bow', 'Shadow Hunter'],
    ['zerk', 'Berserk Potion'],
    ['piggies', 'Golden Pig'],
    ['pots', 'HP Potion'],
    ['l pots', 'Large HP Potion'],
    ['swift boots', 'Air Walker'],
    ['flame bow', 'Flaming Trail'],
    ['small cloud', 'Transformation Magic: Drizzle'],
    ['big cloud', 'Chain Magic: Heavy Rain'],
    ['heavy rain', 'Chain Magic: Heavy Rain'],
    ['transformation magic: heavy rain', 'Chain Magic: Heavy Rain'], // its name until 2026-12-28
    ['amp spell', 'Transformation Magic: Spell Amplification'],
    ['drake', 'Thunder Dragon'],
    ['ED', 'Thunder Dragon'],
    ['wifi staff', 'Staff of the Sage'],
    ['bluetooth staff', 'Staff of the Sage'],
  ])('%s finds %s', (q, name) => {
    expect(find(q)).toContain(name);
  });

  it('Twig finds both Fairy Forest Twig and Wyrd Branch', () => {
    expect(find('twig')).toEqual(expect.arrayContaining(['Fairy Forest Twig', 'Wyrd Branch']));
  });

  it('Staves finds every staff', () => {
    const items = entries.filter((e) => e.kind !== 'gear');
    const staffs = items.filter((e) => e.tags.includes('staff')).map((e) => e.name);
    expect(filterEntries(items, { ...EMPTY_FILTER, text: 'staves' }).map((e) => e.name).sort()).toEqual(staffs.sort());
  });

  it('ones the abbreviation search already covers are not stored as nicknames', () => {
    for (const i of data.items.values()) for (const a of i.aliases) if (a !== 'Staves') expect(nameMatches(i.name, a), `${i.name}: ${a}`).toBe(false);
  });
});

describe('Settings switch', () => {
  it('off: no abbreviations, no nicknames; word-by-word and typed text still work', () => {
    expect(find('bbb', false)).not.toContain('Shadow Hunter');
    expect(find('hb', false)).not.toContain("Hunter's Bow");
    expect(find('h b', false)).toContain("Hunter's Bow");
    expect(find('hunter', false)).toContain("Hunter's Bow");
  });

  it('is on by default, saved, and in the Settings dialog', async () => {
    expect(getSettings().abbrevSearch).toBe(true);
    const { App } = await import('../../src/ui/App');
    const { browserStore } = await import('../../src/ui/saves');
    render(<App store={browserStore(localStorage)} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }, { timeout: 10000 }));
    const card = within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('region', { name: 'Item list' });
    const box = within(card).getByRole('checkbox', { name: 'Abbreviations and nicknames' });
    expect((box as HTMLInputElement).checked).toBe(true);
    fireEvent.click(box);
    expect(getSettings().abbrevSearch).toBe(false);
    expect(JSON.parse(localStorage.getItem('og-sim/settings')!).abbrevSearch).toBe(false);
  }, 30000);
});
vi.setConfig({ testTimeout: 30000 });
