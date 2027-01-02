// @vitest-environment jsdom
/** The Discord suggestions of 2 January 2027, 10:00 UTC: skill pictures on links, the hero's box of pictures, DMG Reduction in the stats, dot shapes. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeAccountStats } from '../../src/engine/accountStats';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema, type Profile } from '../../src/engine/model';
import { aggregateStats } from '../../src/engine/stats';
import { assetUrl, heroPic, skillPic } from '../../src/ui/assets';
import { BuildStats } from '../../src/ui/components/BuildStats';
import { HeroEditor } from '../../src/ui/components/HeroEditor';
import { LinksEditor } from '../../src/ui/components/LinksEditor';
import { TestStats } from '../../src/ui/components/TestStats';
import { DEFAULT_SETTINGS, setSettings } from '../../src/ui/settings';

afterEach(cleanup);

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const profile = (text: string) => loadProfile({ path: 'p', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\n${text}` }, data).profile!;

describe('skill links', () => {
  it('every skill that can be linked has its own picture, not its hero\'s', () => {
    for (const h of data.heroes.values())
      for (const l of h.skill_links) {
        expect(assetUrl(h.skills.find((s) => s.id === l.skill)?.icon), l.skill).toBeTruthy();
        expect(skillPic(h, l.skill), l.skill).not.toBe(heroPic(h));
      }
  });

  it('the slot and its choices show it', () => {
    const p = profile('heroes: [{ id: kai, stars: 9, links: [battle_cry] }, { id: fighter, stars: 9 }, { id: bjorn, stars: 9 }]\nactive_hero: kai\n');
    render(<LinksEditor data={data} profile={p} update={vi.fn()} compact />);
    const from = [...data.heroes.values()].find((h) => h.skill_links.some((l) => l.skill === 'battle_cry'))!;
    const slot = screen.getByRole('listitem', { name: /^Link slot 1: Battle Cry/ });
    expect(slot.querySelector('img')!.getAttribute('src')).toBe(skillPic(from, 'battle_cry'));
    fireEvent.click(slot);
    expect(screen.getByRole('option', { name: /^Battle Cry/ }).querySelector('img')!.getAttribute('src')).toBe(skillPic(from, 'battle_cry'));
  });
});

describe('the hero\'s box of pictures', () => {
  const p = profile('heroes: [{ id: erwen, stars: 6 }, { id: kai, stars: 3 }, { id: fighter, stars: 2 }]\nactive_hero: kai\n');

  it('opens from the picture or the name: heroes by class, the ones not in the Profile locked, stars as chips', () => {
    const onHero = vi.fn();
    let now: Profile = structuredClone(p);
    render(<HeroEditor data={data} profile={now} heroId="kai" onHero={onHero} update={(fn) => fn((now = structuredClone(now)))} />);
    expect(screen.queryByRole('combobox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: data.heroes.get('kai')!.name }));
    const box = within(screen.getByRole('dialog', { name: 'Pick the hero' }));
    expect(box.getAllByRole('option')).toHaveLength(data.heroes.size);
    expect(box.getByRole('option', { name: 'Trixie' })).toHaveProperty('disabled', true);
    expect(box.getByRole('option', { name: 'Trixie' }).title).toMatch(/not in your Profile/);
    fireEvent.click(box.getByRole('option', { name: 'Erwen' }));
    expect(onHero).toHaveBeenCalledWith('erwen');
    fireEvent.click(box.getByRole('radio', { name: '5★' }));
    expect(now.heroes.find((h) => h.id === 'kai')!.stars).toBe(5);
  });

  it("the second hero can't be of the first one's class: greyed, with the reason", () => {
    render(<HeroEditor data={data} profile={p} heroId="kai" onHero={vi.fn()} update={vi.fn()} partnerId={null} onPartner={vi.fn()} />);
    fireEvent.click(within(screen.getByLabelText('Second hero')).getByRole('listitem'));
    const box = within(screen.getByRole('dialog', { name: 'Pick the second hero' }));
    expect(box.getByRole('option', { name: 'Fighter' })).toHaveProperty('disabled', true);
    expect(box.getByRole('option', { name: 'Fighter' }).title).toMatch(/same class/);
    expect(box.getByRole('option', { name: 'Erwen' })).toHaveProperty('disabled', false);
  });
});

describe("a weapon's own DMG Reduction", () => {
  it.each(['staff_of_vitality', 'divine_smite', 'steel_mace', 'morningstar'])('%s: in the Stats tab and the detailed stats; gone without it', (id) => {
    const p = profile(`heroes: [{ id: kai, stars: 9 }]\nactive_hero: kai\ngear: { weapon: { id: ${id}, rarity: mythic, tier: 0, bonus_value: 50 } }\n`);
    const own = (x: Profile) => computeAccountStats(data, x, ['kai']).detailed;
    const stats = aggregateStats(buildLoadout(data, p, LayoutSchema.parse({ placements: [] })));
    const { rerender } = render(<TestStats data={data} own={own(p)} tests={{}} stats={stats} onChange={vi.fn()} />);
    expect((screen.getByLabelText('DMG Reduction') as HTMLInputElement).value).toBe('50');
    const bare: Profile = { ...p, gear: { ...p.gear, weapon: null } };
    rerender(<TestStats data={data} own={own(bare)} tests={{}} stats={stats} onChange={vi.fn()} />);
    expect(screen.queryByLabelText('DMG Reduction')).toBeNull();
    cleanup();
    render(<BuildStats data={data} profile={p} update={vi.fn()} readOnly open />);
    expect(within(screen.getByRole('table', { name: 'Calculated stats' })).getByText('DMG Reduction').closest('tr')!.textContent).toMatch(new RegExp(`50%${data.gear.get(id)!.name}`));
  });
});

describe('item dots', () => {
  it('their shape and size are on the page at once', () => {
    const root = document.documentElement;
    setSettings({ dotShape: 'diamond', dotSize: 140 });
    expect(root.dataset.dots).toBe('diamond');
    expect(root.style.getPropertyValue('--dot')).toBe('1.4');
    setSettings({ ...DEFAULT_SETTINGS });
    expect(root.dataset.dots).toBe('circle');
  });
});
