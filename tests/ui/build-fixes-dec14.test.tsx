// @vitest-environment jsdom
/**
 * Build page fixes (user, 2026-12-14): the pet picker doesn't close on a wobbly mouse; selecting an item doesn't
 * move the bag and the browser can't drag a ghost of the bag; the weapon picker has the same shape for every
 * rarity; pet and skin spawns aren't in the shop list; the battle log can be copied or saved as .txt.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema, type Profile } from '../../src/engine/model';
import { GearEditor } from '../../src/ui/components/GearEditor';
import { PetsEditor } from '../../src/ui/components/PetsEditor';
import { POPOUT_CLOSE_MS } from '../../src/ui/components/SlotPopout';
import { shopEntries } from '../../src/ui/state/browser';
import { logFileName, logLine, logText } from '../../src/ui/state/battleLog';
import type { BattleEvent } from '../../src/engine/combat/types';
import { stylesheet } from '../css';

const ROOT = join(__dirname, '..', '..');
const data = loadGameDataFromDir(join(ROOT, 'data')).data;
const prof = (extra = '') => loadProfile({ path: 'p.yaml', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: rose, stars: 8 }]\nactive_hero: rose\n${extra}` }, data).profile!;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Pets({ start }: { start: Profile }) {
  const [p, setP] = useState(start);
  return <PetsEditor data={data} profile={p} update={(fn) => setP((o) => (fn(o = structuredClone(o)), o))} compact />;
}

describe('pet picker', () => {
  it("doesn't close the moment the mouse leaves: coming back within the grace delay keeps it open", () => {
    vi.useFakeTimers();
    render(<Pets start={prof()} />);
    fireEvent.click(within(screen.getByRole('list', { name: 'Pet slots' })).getAllByRole('listitem', { name: 'Add a pet' })[0]!);
    const host = document.querySelector('.slot-host')!;
    fireEvent.mouseLeave(host);
    act(() => void vi.advanceTimersByTime(POPOUT_CLOSE_MS - 100));
    expect(screen.queryByRole('dialog', { name: 'Add a pet' })).not.toBeNull();
    fireEvent.mouseEnter(host);
    act(() => void vi.advanceTimersByTime(POPOUT_CLOSE_MS * 3));
    expect(screen.queryByRole('dialog', { name: 'Add a pet' })).not.toBeNull();
    fireEvent.mouseLeave(host);
    act(() => void vi.advanceTimersByTime(POPOUT_CLOSE_MS + 10));
    expect(screen.queryByRole('dialog', { name: 'Add a pet' })).toBeNull();
  });

  it('has a margin round the box that counts as inside, and bigger pet pictures', () => {
    expect(stylesheet).toMatch(/\.slot-popout::after \{ content: ''; position: absolute; inset: -24px var\(--margin-right, -24px\) -24px -24px; z-index: -1; \}/);
    expect(stylesheet).toMatch(/\.pet-host \.slot-popout \.gear-pic \{ width: 50px; height: 50px; \}/);
  });
});

describe('weapon picker', () => {
  it('+level is always on its own line, whatever the rarity (Mythic used to wrap, Legendary not)', () => {
    for (const rarity of ['epic', 'legendary', 'mythic']) {
      const p = prof(`gear:\n  weapon: { id: staff_of_vitality, rarity: ${rarity}, tier: 0 }\n`);
      render(<GearEditor data={data} profile={p} update={vi.fn()} loadout={buildLoadout(data, p, LayoutSchema.parse({ placements: [] }))} compact />);
      fireEvent.click(screen.getByRole('listitem', { name: /^weapon 1/ }));
      const tier = screen.getByRole('radiogroup', { name: 'Tier' });
      expect(tier.previousElementSibling?.className, rarity).toBe('row-break');
      cleanup();
    }
    expect(stylesheet).toMatch(/\.slot-popout \.gear-row > \.row > \.row-break \{ flex-basis: 100%; height: 0; \}/);
  });
});

describe('bag box', () => {
  it('the status above the bag is always one line, and the bag and storage take no text selection', () => {
    expect(stylesheet).toMatch(/\.bag-panel > \.panel-head > h2 \{ flex: 1; min-width: 0; contain: inline-size; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; \}/);
    expect(stylesheet).toMatch(/\.bag-wrap, \.storage, \.bag-and-storage, \.bag-and-storage \* \{ user-select: none;/);
    const app = readFileSync(join(ROOT, 'src/ui/app/BagBox.tsx'), 'utf8');
    expect(app).toMatch(/className="bag-and-storage" onDragStart=\{\(e\) => e\.preventDefault\(\)\} onPointerDownCapture=\{\(\) => window\.getSelection\(\)\?\.removeAllRanges\(\)\}/);
  });
});

describe('shop list', () => {
  it('has no pet or skin spawns and no gear', () => {
    const ids = new Set(shopEntries(data).map((e) => e.id));
    const spawns = [...data.items.values()].filter((i) => i.kind !== 'item');
    expect(spawns.length).toBeGreaterThan(0);
    expect(spawns.some((i) => i.name === 'Venomous Spider Egg Sack')).toBe(true);
    for (const s of spawns) expect(ids.has(s.id), s.name).toBe(false);
    for (const g of data.gear.keys()) expect(ids.has(g)).toBe(false);
    expect(ids.size).toBe([...data.items.values()].filter((i) => i.kind === 'item').length);
  });
});

describe('battle log as text', () => {
  const events: Pick<BattleEvent, 't' | 'type' | 'detail'>[] = [
    { t: 0, type: 'attack', detail: 'Torch attacks' },
    { t: 12.25, type: 'heal' },
  ];
  it('one line per event, as shown, with a title line', () => {
    expect(logLine(events[0]!)).toBe('  0.0s Torch attacks');
    expect(logLine(events[1]!)).toBe(' 12.3s heal');
    expect(logText(events, 'Battle log: seed 7')).toBe('Battle log: seed 7\n\n  0.0s Torch attacks\n 12.3s heal\n');
  });
  it('file names are safe', () => {
    expect(logFileName(183486, 'Practice Target (made up)')).toBe('battle-log-practice-target-made-up-seed-183486.txt');
    expect(logFileName('a/b')).toBe('battle-log-seed-a-b.txt');
  });
});

describe('popout stays on screen and joined to its slots (gear box at the bottom of the screen)', () => {
  const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
  const el = (r: DOMRect) => {
    const e = document.createElement('div');
    document.body.appendChild(e);
    e.getBoundingClientRect = () => r;
    return e;
  };
  it('moves up until it fits, and the bridge reaches down to the slots', async () => {
    const { fitPopout } = await import('../../src/ui/components/SlotPopout');
    const pop = el(rect(600, 740));
    const host = el(rect(640, 750));
    fitPopout(pop, host, 700, 1600);
    expect(pop.style.translate).toBe('0 -48px'); // bottom 740 → 692
    expect(pop.style.getPropertyValue('--bridge-top')).toBe('0px');
    expect(pop.style.getPropertyValue('--bridge-bottom')).toBe('-58px'); // reaches the slots' bottom at 750
  });
  it("doesn't move a box that fits; the bridge reaches up to slots above it", async () => {
    const { fitPopout } = await import('../../src/ui/components/SlotPopout');
    const pop = el(rect(300, 400));
    fitPopout(pop, el(rect(250, 310)), 900, 1600);
    expect(pop.style.translate).toBe('');
    expect(pop.style.getPropertyValue('--bridge-top')).toBe('-50px');
    expect(pop.style.getPropertyValue('--bridge-bottom')).toBe('0px');
  });
  it('a box taller than the screen keeps its top on screen', async () => {
    const { fitPopout } = await import('../../src/ui/components/SlotPopout');
    const pop = el(rect(100, 900));
    fitPopout(pop, el(rect(100, 150)), 600, 1600);
    expect(pop.style.translate).toBe('0 -92px'); // top 100 → 8
  });
  it('opens on the left when there is no room on the right (laptop windows have the slots on the right)', async () => {
    const { fitPopout } = await import('../../src/ui/components/SlotPopout');
    const at = (left: number, right: number) => ({ ...rect(100, 150), left, right, width: right - left, x: left }) as DOMRect;
    const pop = el(at(1130, 1530));
    fitPopout(pop, el(at(900, 1100)), 700, 1366);
    expect(pop.style.translate).toBe('-660px 0px'); // its right edge is now 30px left of the slots, like it was on the right
    expect(pop.classList.contains('to-left')).toBe(true); // the bridge changes side with it
    const tight = el(at(330, 730));
    fitPopout(tight, el(at(100, 300)), 700, 600);
    expect(tight.style.translate).toBe('-138px 0px'); // no room on either side: as far left as it needs
    expect(tight.classList.contains('to-left')).toBe(false);
  });
});

describe('short screens: the Gear box fits (user, 2026-12-14: nothing cut off, no page scrolling)', () => {
  it('Skins and Skill links go side by side and the bag runs down beside the Gear box', () => {
    const block = stylesheet.slice(stylesheet.indexOf('@media (min-width: 1481px) and (max-height: 819px)'));
    expect(block.length).toBeGreaterThan(100);
    expect(block).toMatch(/\.gear-in > \.build-bag \{ grid-row: 2 \/ span 2; \}/);
    expect(block).toMatch(/> \.build-setup \{ flex-direction: row; flex-wrap: wrap;/);
    expect(block).toMatch(/:is\(\.setup-skins, \.setup-links\) \{ flex: 1 1 0; min-width: 0; \}/);
  });
});
