// @vitest-environment jsdom
/** Compact Gear / Pets / Skins boxes with the game's empty slots, the skill-link colour, and folding the sidebar (user, 2026-12-13). */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import type { Profile } from '../../src/engine/model';
import { LinksEditor } from '../../src/ui/components/LinksEditor';
import { PetsEditor } from '../../src/ui/components/PetsEditor';
import { SkinsEditor } from '../../src/ui/components/SkinsEditor';
import { DEFAULT_SETTINGS, getSettings, setSettings } from '../../src/ui/settings';
import { stylesheet } from '../css';

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const prof = (extra = '') =>
  loadProfile({ path: 'p.yaml', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: raven, stars: 8 }, { id: bjorn, stars: 0 }]\nactive_hero: raven\n${extra}` }, data).profile!;

afterEach(() => {
  cleanup();
  setSettings({ ...DEFAULT_SETTINGS });
});
beforeEach(() => localStorage.clear());

function Host({ start, kind }: { start: Profile; kind: 'pets' | 'skins' | 'links' }) {
  const [p, setP] = useState(start);
  const update = (fn: (x: Profile) => void) =>
    setP((old) => {
      const c = structuredClone(old);
      fn(c);
      return c;
    });
  if (kind === 'links') return <LinksEditor data={data} profile={p} update={update} compact />;
  return kind === 'pets' ? <PetsEditor data={data} profile={p} update={update} compact /> : <SkinsEditor data={data} profile={p} update={update} compact />;
}

describe('compact Pets box', () => {
  it('shows empty paw slots; clicking one opens pictures by rarity (no automatic pick); picking one adds it (user, 2026-12-13)', () => {
    render(<Host start={prof()} kind="pets" />);
    const slots = screen.getByRole('list', { name: 'Pet slots' });
    const empties = within(slots).getAllByRole('listitem', { name: 'Add a pet' });
    expect(empties.length).toBe(data.config!.pets.max_equipped);
    expect(empties[0]!.className).toContain('slot-pet');
    expect(empties[0]!.querySelector('img.slot-glyph')!.getAttribute('src')).toMatch(/slots\/pet\.png/);
    expect(screen.queryByRole('button', { name: 'Add pet' })).toBeNull();
    fireEvent.click(empties[0]!);
    // Nothing added yet: a picker split by rarity.
    expect(within(slots).getAllByRole('listitem', { name: 'Add a pet' }).length).toBe(data.config!.pets.max_equipped);
    const dialog = screen.getByRole('dialog', { name: 'Add a pet' });
    expect(within(dialog).getByRole('listbox', { name: 'Pets: Mythic' })).toBeTruthy();
    const first = [...data.pets.values()].find((d) => d.rarity === 'mythic')!;
    fireEvent.click(within(dialog).getByRole('option', { name: first.name }));
    const pet = within(slots).getByRole('listitem', { name: /^Pet 1:/ });
    // Its cost as the game's blue gems (user, 2026-12-13).
    expect(pet.querySelectorAll('.slot-cost img').length).toBeGreaterThan(0);
    expect(pet.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('radiogroup', { name: 'Pet stars' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove pet' })).toBeTruthy();
    fireEvent.click(pet);
    expect(screen.queryByRole('button', { name: 'Remove pet' })).toBeNull();
  });
});

describe('compact Skins and Skill links boxes (separate, user 2026-12-13)', () => {
  it('Skins has just its two skin slots; one opens the skin list', () => {
    render(<Host start={prof()} kind="skins" />);
    const slots = screen.getByRole('list', { name: 'Skin slots' });
    const skin = within(slots).getAllByRole('listitem', { name: /^Skin \d: empty/ });
    expect(skin.length).toBe(2);
    expect(skin[0]!.className).toContain('slot-skin');
    expect(within(slots).queryAllByRole('listitem', { name: /^Link slot/ })).toEqual([]);
    expect(screen.queryByRole('listbox', { name: 'Skins' })).toBeNull();
    fireEvent.click(skin[0]!);
    expect(within(screen.getByRole('listbox', { name: 'Skins' })).getAllByRole('option').length).toBeGreaterThan(0);
  });

  it('a locked link slot has a lock and the stars it opens at; an open one has neither', () => {
    render(<Host start={prof().heroes ? { ...prof(), heroes: prof().heroes.map((h) => (h.id === 'raven' ? { ...h, stars: 0 } : h)) } : prof()} kind="links" />);
    const links = within(screen.getByRole('list', { name: 'Link slots' })).getAllByRole('listitem');
    const locked = links.filter((l) => /opens at/.test(l.getAttribute('aria-label')!));
    const open = links.filter((l) => !/opens at/.test(l.getAttribute('aria-label')!));
    for (const l of locked) {
      expect(l.querySelector('.slot-lock')).toBeTruthy();
      expect(l.querySelector('.pic-stars')!.textContent).toMatch(/^★\d+$/);
    }
    for (const l of open) {
      expect(l.querySelector('.slot-lock')).toBeNull();
      expect(l.querySelector('.pic-stars')).toBeNull();
    }
    expect(locked.length).toBeGreaterThan(0);
  });

  it('Skill links has a slot per link (locked ones dimmed); one opens the link pickers', () => {
    render(<Host start={prof()} kind="links" />);
    const slots = screen.getByRole('list', { name: 'Link slots' });
    const links = within(slots).getAllByRole('listitem', { name: /^Link slot/ });
    expect(links.length).toBe(data.config!.heroes.skill_link_stars.length);
    const open = data.config!.heroes.skill_link_stars.filter((s) => s <= 8).length;
    expect(links.filter((l) => !/opens at/.test(l.getAttribute('aria-label')!)).length).toBe(open);
    expect(links[0]!.className).toContain('slot-link');
    expect(screen.queryByRole('listbox', { name: 'Skill links' })).toBeNull();
    fireEvent.click(links[0]!);
    // Every same-class hero's link as that hero's picture; the ones not unlocked yet greyed with a lock (user, 2026-12-13).
    const opts = within(screen.getByRole('listbox', { name: 'Skill links' })).getAllByRole('option');
    const all = [...data.heroes.values()].filter((h) => h.class === data.heroes.get('raven')!.class && h.id !== 'raven').flatMap((h) => h.skill_links);
    expect(opts.length).toBe(all.length);
    expect(opts.some((o) => o.classList.contains('locked') && o.querySelector('.pic-lock'))).toBe(true);
  });
});

describe('skill-link colour', () => {
  it('defaults to the game blue, is kept and sets the slot colour', () => {
    expect(getSettings().linkColor).toBeNull();
    setSettings({ linkColor: '#224488' });
    expect(document.documentElement.style.getPropertyValue('--link-slot')).toBe('#224488');
    expect(JSON.parse(localStorage.getItem('og-sim/settings')!).linkColor).toBe('#224488');
    setSettings({ linkColor: null });
    expect(document.documentElement.style.getPropertyValue('--link-slot')).toBe('');
  });
});

describe('sidebar folded away', () => {
  it('a thin strip keeps the menu button and the tools, and brings the sidebar back', async () => {
    const { App } = await import('../../src/ui/App');
    const { browserStore } = await import('../../src/ui/saves');
    render(<App store={browserStore(localStorage)} />);
    expect(document.querySelector('.topbar')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Hide sidebar' }, { timeout: 10000 }));
    const strip = within(screen.getByRole('toolbar', { name: 'Quick controls' }));
    expect(strip.getByRole('button', { name: 'Settings' })).toBeTruthy();
    expect(strip.getByRole('button', { name: 'Export account' })).toBeTruthy();
    expect(strip.getByLabelText('Import account')).toBeTruthy();
    fireEvent.click(strip.getByRole('button', { name: 'Show sidebar' }));
    expect(document.querySelector('.sidebar')).toBeTruthy();
    expect(screen.queryByRole('toolbar', { name: 'Quick controls' })).toBeNull();
  }, 30000);
});

describe('hero filter for a hero you are not playing', () => {
  it('lists only the exclusives your stars unlock as starting equipment', async () => {
    const { ItemBrowser } = await import('../../src/ui/components/ItemBrowser');
    const { container } = render(<ItemBrowser data={data} supplyIds={new Set()} onPick={() => {}} onEdit={() => {}} heroOptions={[{ id: 'spark', name: 'Spark', tag: '4★', only: ['lightning_rod_wand'] }]} />);
    fireEvent.change(container.querySelector('select[aria-label="Hero"]')!, { target: { value: 'spark' } });
    expect(container.textContent).toContain('Lightning Rod Wand');
    expect(container.textContent).not.toContain('Astrape');
  });
});

describe('Build box lines', () => {
  it('line 1: the name, the build list, New build and Save; line 2: Import, Export, then the toggle', async () => {
    const { BuildPicker } = await import('../../src/ui/components/BuildPicker');
    const noop = () => {};
    const { container } = render(<BuildPicker builds={['a']} active="a" dirty={false} onLoad={noop} onSave={noop} onDelete={noop} onNew={noop} onImportCode={noop} makeCode={() => 'A'} label="Build" headButtons={<button>toggle</button>} />);
    const [l1, l2] = [container.querySelector('.picker-line')!, container.querySelector('.picker-actions')!];
    expect(l1.textContent).toMatch(/^Build.*a.*Save$/);
    expect([...l1.querySelectorAll('.bar-icon')].map((b) => b.getAttribute('aria-label'))).toEqual(['New build']);
    expect([...l2.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Import', 'Export', 'toggle']);
  });

  it('the compact left column: Gear beside Skins and links, Pets below, no points bar in compact pets', () => {
    const css = stylesheet;
    // Compact boxes: Gear beside Skins over Skill links (same size), side by side without compact Gear.
    expect(css).toMatch(/\.slots-cluster > \.cluster-right > \* \{ flex: 1 1 0;/);
    expect(css).toMatch(/\.slots-cluster\.no-gear > \.cluster-right \{ flex-direction: row; \}/);
    expect(css).toMatch(/\.build-setup > \* \{ flex-shrink: 0; \}/);
    // The Checks icons sit on the middle of the title (user, 2026-12-13).
    expect(css).toMatch(/\.panel-head h2:has\(\.check-counts\) \{ display: flex; align-items: center;/);
    render(<Host start={prof()} kind="pets" />);
    expect(document.querySelector('.meter')).toBeNull();
  });
});
