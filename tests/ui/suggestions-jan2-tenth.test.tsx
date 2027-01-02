// @vitest-environment jsdom
/** The Discord suggestions of 2 January 2027, 14:25 UTC: the game's tag signs on blessings, the message's look, no ring on a picked rarity, the pin, the empty item box. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema, ProfileSchema } from '../../src/engine/model';
import { aggregateStats } from '../../src/engine/stats';
import { ItemBox } from '../../src/ui/app/ItemBox';
import { MessageToast } from '../../src/ui/app/MessageBoxes';
import type { Messages } from '../../src/ui/app/useMessages';
import { KeybindsCard } from '../../src/ui/app/KeybindsCard';
import { DEFAULT_SETTINGS } from '../../src/ui/settings';
import { assetUrl } from '../../src/ui/assets';
import { BlessingChips } from '../../src/ui/components/BlessingChips';
import { stylesheet } from '../css';

afterEach(cleanup);

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;

describe('blessings about a tag', () => {
  const tagged = [...data.blessings.values()].filter((b) => /^\[.*DMG$/.test(b.name));
  it("show the game's sign for it, and every sign is in the site", () => {
    expect(tagged.length).toBeGreaterThan(15);
    expect(tagged.filter((b) => !b.icon?.startsWith('07_UI/Icon/ItemTag/') || !assetUrl(b.icon)).map((b) => b.id)).toEqual([]);
  });
  it('each tag has its own sign, the same on a class blessing and a hero\'s', () => {
    const signs = new Map<string, Set<string>>();
    for (const b of tagged) signs.set(b.name, (signs.get(b.name) ?? new Set()).add(b.icon!));
    expect([...signs.values()].every((s) => s.size === 1)).toBe(true);
    expect(new Set([...signs.values()].flatMap((s) => [...s])).size).toBe(signs.size);
  });
  it('are drawn on the tiles', () => {
    render(<BlessingChips data={data} hero={data.heroes.get('kai')!} equipped={[{ id: 'sword_weapon_dmg', rarity: 'epic', value: 5 }]} slots={1} />);
    expect(screen.getByRole('img', { name: '[Sword] DMG' }).getAttribute('src')).toMatch(/ItemTag_Sword/);
  });
});

it('a message has its sign, a second line for the time, its button and a cross', () => {
  const run = vi.fn();
  const messages = { message: { text: 'Brought back your unsaved changes', detail: 'From 2 Jan', action: { label: 'Discard them', run } }, messageLeaving: false, setMessage: vi.fn() } as unknown as Messages;
  render(<MessageToast messages={messages} place="top-right" />);
  expect(document.querySelector('.message-sign svg')).toBeTruthy();
  expect(screen.getByText('From 2 Jan')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Discard them' }));
  expect(run).toHaveBeenCalled();
});

it('a picked rarity has no ring of its own', () => {
  expect(stylesheet).not.toMatch(/^\.chip\.on \{[^}]*outline: 2px/m);
});

it('the empty item box holds only its dots', () => {
  const itemBox = { pinned: null, setPinned: vi.fn(), setPeek: vi.fn(), keepPeek: vi.fn() } as unknown as Parameters<typeof ItemBox>[0]['itemBox'];
  render(<ItemBox contents={[]} itemBox={itemBox} flashInBag={vi.fn()} />);
  expect(screen.getByRole('img', { name: 'No item picked' }).parentElement!.children).toHaveLength(1);
  expect(screen.queryByText('Item details')).toBeNull();
});

it('the keys 1 to 0 for the item list are off by default, and then not under Keybinds (owner, 2027-01-02: "off by default but make it a setting")', () => {
  expect(DEFAULT_SETTINGS.numberKeys).toBe(false);
  const { rerender } = render(<KeybindsCard settings={DEFAULT_SETTINGS} />);
  expect(screen.queryByText('Pick item 1 of the list')).toBeNull();
  rerender(<KeybindsCard settings={{ ...DEFAULT_SETTINGS, numberKeys: true }} />);
  expect(screen.getByText('Pick item 1 of the list')).toBeTruthy();
});

it('an item box of its own can keep the last item after a click away, until that item is gone (Discord suggestion, 2027-01-02)', () => {
  expect(DEFAULT_SETTINGS.keepDetails).toBe(false);
  const itemBox = { pinned: null, setPinned: vi.fn(), setPeek: vi.fn(), keepPeek: vi.fn() } as unknown as Parameters<typeof ItemBox>[0]['itemBox'];
  const loadout = buildLoadout(data, ProfileSchema.parse({ basic_stats: { hp: '1M', atk: '100K', initial_block: 0 } }), LayoutSchema.parse({ placements: [{ id: 'rock#1', item: 'rock', x: 0, y: 0 }] }));
  const details = { s: aggregateStats(loadout).items.get('rock#1')!, syn: undefined, start: undefined, names: (id: string) => id };
  const again = vi.fn((): typeof details | null => details);
  const box = (contents: { key: string; details: typeof details }[], keep: boolean) => <ItemBox contents={contents} again={keep ? again : null} itemBox={itemBox} flashInBag={vi.fn()} />;
  const { rerender } = render(box([{ key: 'rock#1', details }], true));
  rerender(box([], true));
  expect(screen.getByRole('complementary', { name: 'Item details' }).textContent).toMatch(/Rock/);
  expect(again).toHaveBeenLastCalledWith('rock#1');
  rerender(box([], false));
  expect(screen.getByRole('img', { name: 'No item picked' })).toBeTruthy();
  again.mockReturnValue(null);
  rerender(box([], true));
  expect(screen.getByRole('img', { name: 'No item picked' })).toBeTruthy();
});
