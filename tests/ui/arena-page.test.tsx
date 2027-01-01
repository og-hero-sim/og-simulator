// @vitest-environment jsdom
/** The arena puzzles and the best builds on the Puzzle page (owner and players, 2026-12-29). */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeArena, encodeArena } from '../../src/engine/arena/code';
import { entryIssues, fromArenaBuild, isSameBuild, limitsOf, loadoutOf, mythicPieces, sideOf } from '../../src/engine/arena/league';
import { realismOf } from '../../src/engine/arena/realism';
import { arenaCheck, arenaFight, arenaPuzzle, arenaScore, scoreOf } from '../../src/engine/arena/puzzle';
import { loadGameDataFromDir, readDataDir } from '../../src/engine/loader-node';
import { dragonGem } from '../../src/ui/assets';
import { twoRows } from '../../src/ui/components/ArenaPics';
import { tileText, workRows } from '../../src/ui/components/PuzzleBreakdown';
import { PuzzlePage } from '../../src/ui/components/PuzzlePage';
import { readArena, saveArena } from '../../src/ui/state/arenas';
import { LADDER_URL, forgetDraws } from '../../src/ui/state/ladder';
import { drawFrom } from '../../src/engine/arena/draw';
import { encodeLeagueBuild } from '../../src/engine/arena/code';
import { enginePool } from '../../src/ui/workers/pool';

const { data: all } = loadGameDataFromDir(join(__dirname, '../../data'));
enginePool().setData(readDataDir(join(__dirname, '../../data')));
/** Three builds per league and a few fights are enough here. Without the skins whose items come and go with the bag. */
const fewFights = (target_fights: number, other_fights: number) => ({ ...all.arena!, rules: { ...all.arena!.rules, target_fights, other_fights } });
const data = { ...all, arena: fewFights(40, 10), arena_builds: ['master', 'diamond', 'platinum'].flatMap((l) => all.arena_builds.filter((b) => b.league === l).slice(0, 3)).map((b) => ({ ...b, skins: b.skins?.filter((s) => !all.skins.get(s)!.spawns.length) })) };
const SEED = 'arena-diamond-2026-12-31';
const P = arenaPuzzle(data, SEED)!;

const copied: string[] = [];
const said: string[] = [];
/** What the ladder's address answers; unless a test says otherwise, nothing was ever published. */
let ladder: () => Promise<Response>;
beforeEach(() => {
  ladder = async () => new Response('', { status: 404 });
  forgetDraws();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === LADDER_URL ? ladder() : new Response('', { status: 404 }))));
  localStorage.clear();
  copied.length = said.length = 0;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async (t: string) => void copied.push(t)) } });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const open = (link: string | null) => render(<PuzzlePage data={data} say={(t) => said.push(t)} link={link} />);
const score = () => screen.getByLabelText('My score').textContent!;
const checkButton = () => screen.getByRole('button', { name: /^Check/ }) as HTMLButtonElement;
/** Presses Check and waits for the score. */
const scored = () => {
  fireEvent.click(checkButton());
  return waitFor(() => expect(score()).toMatch(/^\d+\.\d$/), { timeout: 25000 });
};
const copyButton = () => screen.getByRole('button', { name: /Copy my best/ }) as HTMLButtonElement;

describe('Arena puzzle', () => {
  it("starts from the target's own build, scores it the way the bot does, and doesn't call it a discovery", async () => {
    open(SEED);
    expect(screen.getByRole('tab', { name: 'Diamond' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText(P.target.name)).toBeTruthy();
    expect(screen.getByRole('list', { name: "The league's other builds" }).children).toHaveLength(P.others.length);
    await scored();
    expect(score()).toBe(arenaScore(data, P, P.target.entry).score.toFixed(1));
    expect(screen.getByText(`Already in the league: ${P.target.name}`)).toBeTruthy();
    expect(copyButton().disabled).toBe(true);
  }, 40000);

  it('fights only when Check is pressed, and again only after the next press (owner, 2026-12-30: "add a check button rather than always testing on every move")', async () => {
    open(SEED);
    await new Promise((r) => setTimeout(r, 1500));
    expect([score(), checkButton().textContent, checkButton().disabled]).toEqual(['-', 'Check', false]);
    // What it costs needs no fights.
    expect(document.querySelector('.real-button')!.textContent).toMatch(/achievable/);
    await scored();
    await waitFor(() => expect(checkButton().textContent).toBe('Checked'), { timeout: 25000 });
    fireEvent.click(document.querySelector('.arena-room .item-cell')!);
    fireEvent.click(screen.getByRole('button', { name: 'Rotate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await new Promise((r) => setTimeout(r, 1500));
    expect([score(), checkButton().textContent]).toEqual(['-', 'Check']);
    await scored();
  }, 60000);

  it('refines the score with more fights than it shows, and only then keeps it as the best (owner, 2026-12-30: "increase sample size")', async () => {
    const more = { ...data, arena: fewFights(500, 120) };
    const p = arenaPuzzle(more, SEED)!;
    // A bag of the league with another hero is another build. One that wins some and loses some, so that it isn't decided after 100.
    const own = [p.target, ...p.others]
      .flatMap((r) => [...more.heroes.keys()].map((hero) => ({ ...r.entry, hero, links: [], blessings: [], skins: [], slots: undefined })))
      .filter((e) => !entryIssues(more, p.limits, e).length && ![p.target, ...p.others].some((o) => isSameBuild(more, o.entry, e)))
      .find((e) => {
        const { target, others } = arenaScore(more, p, e, 1000, 10);
        return [target, ...others].some((w) => w > 0.2 && w < 0.8);
      })!;
    expect(own).toBeTruthy();
    saveArena(SEED, { check: arenaCheck(p), now: own });
    render(<PuzzlePage data={more} say={(t) => said.push(t)} link={SEED} />);
    await scored();
    expect(screen.getByLabelText('My score').className).toContain('part');
    expect(copyButton().disabled).toBe(true);
    await waitFor(() => expect(copyButton().disabled).toBe(false), { timeout: 60000 });
    expect(screen.getByLabelText('My score').className).not.toContain('part');
    const s = arenaScore(more, p, own);
    expect(score()).toBe(s.score.toFixed(1));
    // The picker has the first 100, whatever comes after.
    fireEvent.click(screen.getByTitle(/^See the target's build/));
    expect(document.querySelectorAll('.battle-chip')).toHaveLength(100);
    if (s.target > 0 && s.target < 1) expect(document.querySelector('.battle-chips-head')!.textContent).toBe(`${Math.round(s.target * 100)}% of 500 wonPick one of the first 100`);
  }, 90000);

  it('changing it counts: the code for Discord holds the best build so far', async () => {
    const own = { ...P.target.entry, placements: P.target.entry.placements.filter((q, i) => data.gear.has(q.item) || i % 2) };
    saveArena(SEED, { check: arenaCheck(P), now: own });
    open(SEED);
    await scored();
    expect(copyButton().disabled).toBe(false);
    fireEvent.click(copyButton());
    await waitFor(() => expect(copied).toHaveLength(1));
    const read = decodeArena(data, copied[0]!);
    expect(read).toMatchObject({ ok: true, puzzle: { seed: SEED } });
    expect(read.ok && read.entry.placements).toHaveLength(own.placements.length);
    expect(said[0]).toMatch(/\/submit/);
  }, 40000);

  it('another hero loses what they can\'t buy and the links that aren\'t theirs; Undo brings it back', () => {
    open(SEED);
    const before = readArena(SEED, arenaCheck(P))!.now;
    const mine = data.heroes.get(before.hero)!;
    const other = [...data.heroes.values()].find((h) => h.class !== mine.class)!;
    fireEvent.click(within(screen.getByRole('list', { name: 'Hero slot' })).getByRole('listitem'));
    fireEvent.click(screen.getByRole('option', { name: new RegExp(`^${other.name}`) }));
    const now = readArena(SEED, arenaCheck(P))!.now;
    expect(now.hero).toBe(other.id);
    expect(now.links).toEqual([]);
    for (const p of now.placements) expect(data.items.get(p.item)?.class_restriction.filter((c) => c !== other.class) ?? []).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(readArena(SEED, arenaCheck(P))!.now).toEqual(before);
  });

  it('new gear takes the old piece\'s place, and Mythic pieces stay within the limit', () => {
    open(SEED);
    const before = readArena(SEED, arenaCheck(P))!.now;
    const to = [...data.gear.values()].find((g) => g.slot === 'shield' && g.s_rank && g.id !== before.gear.shield)!;
    fireEvent.click(within(screen.getByRole('list', { name: 'Gear slots' })).getAllByRole('listitem')[1]!);
    fireEvent.click(screen.getByRole('option', { name: new RegExp(`^${to.name.replace(/'/g, ".")}`) }));
    const now = readArena(SEED, arenaCheck(P))!.now;
    expect(now.gear.shield).toBe(to.id);
    expect(now.placements.some((p) => p.item === before.gear.shield)).toBe(false);
    expect(now.mythic.length).toBe(before.mythic.length);
  });

  it.each([['rings', 3], ['gloves', 5]] as const)('takes two of the same: %s (owner, 2026-12-30), and both count as Mythic', (kind, slotAt) => {
    open(SEED);
    const now = () => readArena(SEED, arenaCheck(P))!.now;
    const slot = (i: number) => fireEvent.click(within(screen.getByRole('list', { name: 'Gear slots' })).getAllByRole('listitem')[i]!);
    const pick = (id: string) => fireEvent.click(screen.getByRole('option', { name: new RegExp(`^${data.gear.get(id)!.name.replace(/'/g, '.')}`) }));
    const worn = now().gear[kind] as [string, string];
    const first = worn[0];
    const second = worn[1] !== first ? worn[1] : [...data.gear.values()].find((g) => g.slot === data.gear.get(first)!.slot && g.id !== first)!.id;
    slot(slotAt);
    pick(first);
    expect(now().gear[kind]).toEqual([first, first]);
    expect(now().placements.filter((p) => p.item === first)).toHaveLength(2);
    expect(now().placements.some((p) => p.item === second)).toBe(false);
    const limits = limitsOf(data, 'diamond')!;
    expect(mythicPieces(now())).toBeLessThanOrEqual(limits.mythic!);
    expect(entryIssues(data, limits, now())).toEqual([]);
    // One of them can go again.
    pick(second);
    expect(now().gear[kind]).toEqual([first, second]);
  });

  it('an item dragged off the bag to another box is out, inside the bag\'s box it goes back (owner, 2026-12-30)', () => {
    open(SEED);
    const ptr = (el: Element, type: string, x: number, y: number) => fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
    const now = () => readArena(SEED, arenaCheck(P))!.now.placements;
    const before = now().length;
    const dragTo = (to: Element, held = () => {}) => {
      ptr(document.querySelector('.arena-room .item-cell')!, 'pointerdown', 5, 5);
      ptr(to, 'pointermove', 30, 30);
      held();
      ptr(to, 'pointerup', 30, 30);
    };
    dragTo(document.querySelector('.arena-line')!);
    expect(now()).toHaveLength(before);
    dragTo(document.querySelector('.arena-shop .panel')!, () => expect(document.querySelector('.remove-overlay')?.textContent).toBe('Remove item'));
    expect(now()).toHaveLength(before - 1);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(now()).toHaveLength(before);
  });

  it('has a storage: items in it are not in the build and cost nothing; Undo and a reload keep it (owner, 2026-12-30)', () => {
    const ui = open(SEED);
    const ptr = (el: Element, type: string, x: number, y: number) => fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
    const saved = () => readArena(SEED, arenaCheck(P))!;
    const before = saved().now.placements.length;
    const drag = (from: Element, to: Element) => {
      ptr(from, 'pointerdown', 5, 5);
      ptr(to, 'pointermove', 30, 30);
      ptr(to, 'pointerup', 30, 30);
    };
    const box = () => screen.getByRole('region', { name: 'Storage' });
    drag(document.querySelector('.arena-room .item-cell')!, box());
    expect(saved().now.placements).toHaveLength(before - 1);
    expect(saved().stored).toHaveLength(1);
    expect(entryIssues(data, limitsOf(data, 'diamond')!, saved().now)).toEqual([]);
    ui.unmount();
    open(SEED);
    expect(box().querySelectorAll('.stored-item')).toHaveLength(1);
    // Let go over another box of the page, it's gone.
    drag(box().querySelector('.stored-item')!, document.querySelector('.arena-shop .panel')!);
    expect(saved().stored).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(saved().stored).toHaveLength(1);
  });

  it("puts the pets' items in the bag to move around, and takes them out with the pet (owner, 2026-12-30)", () => {
    const own = { ...P.target.entry, pets: ['venomous_spider'], placements: P.target.entry.placements.filter((q, i) => data.gear.has(q.item) || i % 2) };
    saveArena(SEED, { check: arenaCheck(P), now: own });
    open(SEED);
    const sacks = () => readArena(SEED, arenaCheck(P))!.now.placements.filter((p) => data.items.get(p.item)?.kind === 'pet_spawn');
    expect(sacks().length).toBeGreaterThan(0);
    expect(document.querySelector('.arena-room .spawn-shadow')).toBeTruthy();
    fireEvent.pointerDown(document.body); // the test before this one ended on a drag
    fireEvent.click(within(screen.getByRole('list', { name: 'Pet slots' })).getAllByRole('listitem')[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Remove pet' }));
    expect(sacks()).toHaveLength(0);
  });

  it("picks blessings and skins at the league's rarity and stars (owner, 2026-12-30)", () => {
    const own = { ...P.target.entry, blessings: [], skins: [] };
    saveArena(SEED, { check: arenaCheck(P), now: own });
    open(SEED);
    const now = () => readArena(SEED, arenaCheck(P))!.now;
    fireEvent.click(within(screen.getByRole('list', { name: 'Blessings' })).getByRole('listitem'));
    for (const c of ['warrior', 'ranger', 'wizard']) expect(dragonGem(c)).toMatch(/DragonGem/);
    const any = screen.getByRole('radiogroup', { name: 'Any hero' });
    for (let i = 0; i < 5; i++) fireEvent.click(within(any).getByRole('radio', { name: 'All DMG' }));
    expect(now().blessings).toEqual(Array(5).fill('all_dmg'));
    // Full: only a slot on the left can be changed, and opening it again starts with the first.
    expect((within(any).getByRole('radio', { name: 'Item Haste' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText('All DMG +12.5%').length).toBeGreaterThan(4);
    fireEvent.click(screen.getAllByRole('tab', { name: 'All DMG +12.5%' })[1]!);
    fireEvent.click(within(any).getByRole('radio', { name: 'Item Haste' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove All DMG' })[0]!);
    expect(now().blessings).toEqual(['item_haste', 'all_dmg', 'all_dmg', 'all_dmg']);
    fireEvent.click(within(any).getByRole('radio', { name: 'HP' }));
    const gem = () => within(screen.getByRole('list', { name: 'Blessings' })).getByRole('listitem');
    fireEvent.click(gem());
    fireEvent.click(gem());
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Any hero' })).getByRole('radio', { name: 'Crit DMG' }));
    expect(now().blessings).toEqual(['crit_dmg', 'all_dmg', 'all_dmg', 'all_dmg', 'hp']);

    fireEvent.click(within(screen.getByRole('list', { name: 'Skin slots' })).getAllByRole('listitem')[0]!);
    fireEvent.click(within(document.querySelector('.skin-pics') as HTMLElement).getAllByRole('option')[0]!);
    expect(now().skins).toHaveLength(1);
    expect(entryIssues(data, P.limits, now())).toEqual([]);
  }, 30000);

  it('fights again when a blessing or a skin changes (owner, 2026-12-30: "how is it ever possible for me to live less than 13 seconds")', async () => {
    // Raven's "Evade all attacks for 3s": a blessing makes it longer.
    // In the target's gear, but with a weapon and shield that let it matter: two tanks only ever run out of time.
    const { gear, placements } = P.target.entry;
    const pieces = (slot: string) => [...data.gear.values()].filter((g) => g.slot === slot).map((g) => g.id);
    const own = pieces('weapon')
      .flatMap((weapon) => pieces('shield').map((shield) => ({ weapon, shield })))
      .map((swap) => {
        const item = (id: string) => (id === gear.weapon ? swap.weapon : id === gear.shield ? swap.shield : id);
        return { ...P.target.entry, gear: { ...gear, ...swap }, mythic: [], hero: 'raven', links: [], blessings: [] as string[], skins: [] as string[], placements: placements.filter((q) => data.gear.has(q.item)).map((q) => ({ ...q, item: item(q.item) })) };
      })
      .find((e) => !entryIssues(data, P.limits, e).length && arenaFight(data, sideOf(data, P.limits, e), P.target, { seed: 1000, turned: false }).duration < 25)!;
    expect(own).toBeTruthy();
    saveArena(SEED, { check: arenaCheck(P), now: own });
    open(SEED);
    const battles = async () => {
      await scored();
      fireEvent.click(screen.getByTitle(/^See the target's build/));
      const times = [...document.querySelectorAll('.battle-chip')].map((c) => c.textContent);
      fireEvent.click(within(document.querySelector('.arena-look') as HTMLElement).getByRole('button', { name: 'Close' }));
      return times;
    };
    const before = await battles();
    fireEvent.click(within(screen.getByRole('list', { name: 'Blessings' })).getByRole('listitem'));
    fireEvent.click(screen.getByRole('radio', { name: /Outlaw Tactics/ }));
    expect(readArena(SEED, arenaCheck(P))!.now!.blessings).toEqual(['raven_outlaw_tactics']);
    expect(score()).not.toMatch(/^\d/);
    expect(await battles()).not.toEqual(before);
    expect(score()).toBe(arenaScore(data, P, { ...own, blessings: ['raven_outlaw_tactics'] }).score.toFixed(1));
    fireEvent.click(within(screen.getByRole('list', { name: 'Skin slots' })).getAllByRole('listitem')[0]!);
    fireEvent.click(within(document.querySelector('.skin-pics') as HTMLElement).getAllByRole('option')[0]!);
    expect(readArena(SEED, arenaCheck(P))!.now!.skins).toHaveLength(1);
    expect(score()).not.toMatch(/^\d/);
  }, 60000);

  it("marks the slots Venom's skill works on, and the code carries them (owner, 2026-12-30)", () => {
    saveArena(SEED, { check: arenaCheck(P), now: { ...P.target.entry, hero: 'venom', links: [], blessings: [], skins: [], placements: P.target.entry.placements.filter((q) => data.gear.has(q.item)) } });
    open(SEED);
    const button = () => screen.getByRole('button', { name: /^Poison Coating/ });
    expect(button().textContent).toMatch(/0\/2$/);
    fireEvent.click(button());
    const cells = () => document.querySelectorAll('.arena-room .bag .cell.on');
    for (const i of [0, 9, 20]) fireEvent.click(cells()[i]!);
    // Only as many as the skill has.
    expect(button().textContent).toMatch(/2\/2$/);
    const { slots } = readArena(SEED, arenaCheck(P))!.now;
    expect(slots).toHaveLength(2);
    const back = decodeArena(data, encodeArena(P, readArena(SEED, arenaCheck(P))!.now));
    expect(back.ok && back.entry.slots).toEqual(slots);
  });

  it('shows every battle against a build of the league, and the breakdown of the one picked (owner, 2026-12-30)', async () => {
    open(SEED);
    await scored();
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    const list = within(screen.getByRole('dialog')).getAllByRole('option');
    expect(list).toHaveLength(40);
    const won = list.filter((b) => b.title.includes('won')).length;
    expect(screen.getByText(`${won} of 40 won`)).toBeTruthy();
    fireEvent.click(list[39]!);
    expect(within(screen.getByRole('dialog')).getByRole('region', { name: 'Battle breakdown' })).toBeTruthy();
    expect(screen.getAllByRole('option', { selected: true })[0]!.title).toMatch(/^Battle 40/);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    fireEvent.click(within(screen.getByRole('list', { name: "The league's other builds" })).getAllByRole('listitem')[0]!);
    expect(within(screen.getByRole('dialog')).getAllByRole('option')).toHaveLength(10);
  }, 40000);

  it('the pet picker has the shop pets too (owner, 2026-12-30: "include econ pets")', () => {
    open(SEED);
    // A new press: the click right after a drag doesn't count (the test before this one ended on a drag).
    fireEvent.pointerDown(document.body);
    fireEvent.click(within(screen.getByRole('list', { name: 'Pet slots' })).getAllByRole('listitem')[0]!);
    const shop = [...data.pets.values()].filter((p) => p.role === 'economy' && !p.ignored);
    expect(shop.length).toBeGreaterThan(0);
    for (const p of shop) expect(document.querySelector(`.slot-popout [title^="${p.name}"][title*="only helps to afford the bag"]`), p.name).toBeTruthy();
  });

  it('shows how achievable the build is, and leaves the score alone (owner, 2026-12-30: "a low score doesnt make a build worse, it just means you should try longer")', async () => {
    // The target without its shop pets, items swapped for the priciest of the same shape until it isn't fully achievable any more.
    const e = P.target.entry;
    let hard = { ...e, pets: e.pets.filter((id) => data.pets.get(id)!.role !== 'economy') };
    const items = [...data.items.values()].filter((i) => i.kind === 'item' && i.shape).sort((a, b) => b.value - a.value);
    hard.placements.forEach((q, at) => {
      if (realismOf(data, P.limits, hard).realism < 1) return;
      const own = data.items.get(q.item);
      for (const i of own ? items.filter((x) => x.value > own.value && JSON.stringify(x.shape) === JSON.stringify(own.shape)) : []) {
        const next = { ...hard, placements: hard.placements.map((x, k) => (k === at ? { ...x, item: i.id } : x)) };
        if (entryIssues(data, P.limits, next).length) continue;
        hard = next;
        break;
      }
    });
    expect(entryIssues(data, P.limits, hard)).toEqual([]);
    const r = realismOf(data, P.limits, hard);
    expect(r.realism).toBeLessThan(1);
    saveArena(SEED, { check: arenaCheck(P), now: hard });
    open(SEED);
    await scored();
    const s = arenaScore(data, P, hard);
    expect(s.score).toBeGreaterThan(0);
    expect(s.score).toBe(scoreOf(data, P, s.target, s.others).score);
    expect(score()).toBe(s.score.toFixed(1));
    expect(screen.getByLabelText('My score').title).not.toMatch(/achievable/);
    const shown = document.querySelector<HTMLElement>('.real-button')!;
    // The items' own values, whatever it takes to find them.
    expect(r.cost).toBe(hard.placements.reduce((a, q) => a + (data.items.get(q.item)?.value ?? 0), 0));
    expect(r.max).toBeLessThan(r.cost);
    expect(shown.textContent).toBe(` ${r.cost} / ~${r.suggested}${Math.round(100 * r.realism)}% achievable`);
    expect(shown.title).toMatch(/^\d+% achievable: these items cost \d+ coins, and a good player gets about \d+ coins' worth of them\. .*about \d+ rerolls.*only means it takes more tries to get: the score stays the same\.$/);
  }, 40000);

  it('says what breaks the league\'s rules instead of a score', () => {
    const items = P.target.entry.placements;
    saveArena(SEED, { check: arenaCheck(P), now: { ...P.target.entry, placements: [items[0]!, { ...items[1]!, x: items[0]!.x, y: items[0]!.y }] } });
    open(SEED);
    expect(score()).toBe('-');
    expect(document.querySelector('.arena-problem.bad')!.textContent).not.toBe('');
  });

  it('opens a build somebody sent, and says so when the data changed since', () => {
    const e = { ...P.target.entry, placements: P.target.entry.placements.slice(0, 6) };
    open(encodeArena(P, e));
    expect(readArena(SEED, arenaCheck(P))!.now.placements).toHaveLength(6);
    cleanup();
    open(`OGA1.${SEED}.zzz.${encodeArena(P, e).split('.').at(-1)}`);
    expect(said[0]).toMatch(/another version of the game data/);
  });
});

describe('Best builds', () => {
  it('shows the best of each league with its starting equipment, and opens it in its league', async () => {
    open('best');
    for (const l of ['Master', 'Diamond', 'Platinum']) {
      const b = data.arena_builds.find((x) => x.league === l.toLowerCase())!;
      const box = within(screen.getByRole('region', { name: l }));
      expect(box.getByText(data.heroes.get(b.hero)!.name)).toBeTruthy();
      for (const id of b.start!) expect(box.getAllByAltText(data.items.get(id)!.name).length).toBeGreaterThan(0);
      expect(box.getByText('Start with')).toBeTruthy();
    }
    const platinum = within(screen.getByRole('region', { name: 'Platinum' }));
    fireEvent.click(within(platinum.getByRole('list', { name: 'Platinum builds' })).getAllByRole('listitem')[1]!);
    fireEvent.click(platinum.getByRole('button', { name: 'Try it' }));
    expect(screen.getByRole('tab', { name: 'Platinum' }).getAttribute('aria-selected')).toBe('true');
    const second = data.arena_builds.filter((b) => b.league === 'platinum')[1]!;
    expect(await screen.findByRole('listitem', { name: new RegExp(`^Hero: ${data.heroes.get(second.hero)!.name}`) })).toBeTruthy();
  }, 40000);

  it('says how realistic each best build is', () => {
    open(null);
    fireEvent.click(screen.getByRole('tab', { name: 'Best builds' }));
    for (const id of ['master', 'diamond', 'platinum']) {
      const b = data.arena_builds.find((x) => x.league === id)!;
      expect(screen.getByRole('region', { name: limitsOf(all, id)!.name }).querySelector('.real-button')!.textContent).toMatch(new RegExp(`^ \\d+ / ~\\d+${Math.round(b.realism!)}%$`));
    }
    // One list: a build that's hard to get is as good as any other.
    for (const name of ['Achievable', 'Any items']) expect(screen.queryByRole('tab', { name })).toBeNull();
  });

  it('remembers which puzzles were open', () => {
    open(null);
    expect(screen.getByRole('tab', { name: 'Arena puzzle' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'Random puzzle' }));
    cleanup();
    open(null);
    expect(screen.getByRole('tab', { name: 'Random puzzle' }).getAttribute('aria-selected')).toBe('true');
  });
});

describe("a day's puzzle drawn from the build ladder (owner, 2026-12-31)", () => {
  const DAY = '2027-01-05';
  const seed = `arena-diamond-${DAY}`;
  // The league's builds the other way round, so that the draw's target is another build.
  const from = data.arena_builds.filter((b) => b.league === 'diamond').reverse().map((b) => ({ code: encodeLeagueBuild('diamond', fromArenaBuild(b)), name: `Drawn ${b.name}`, by: 'Someone' }));
  const drawn = drawFrom(data, seed, from, from.map((_, i) => from.map((_, j) => (i === j ? 0.5 : i < j ? 0.8 : 0.2))));
  const file = (days: unknown) => async () => new Response(JSON.stringify({ v: 2, updated: 'x', fights: 100, waiting: 0, left: 0, builds: [], days }));
  const drawnPuzzle = arenaPuzzle(data, seed, { [DAY]: { diamond: drawn } })!;
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(`${DAY}T12:00:00Z`) }));

  it('plays the drawn builds, also from a code, which is read with the same draw', async () => {
    ladder = file({ [DAY]: { diamond: drawn } });
    open(encodeArena(drawnPuzzle, drawnPuzzle.others[0]!.entry));
    expect(screen.getByText(/Loading the day's opponents/)).toBeTruthy();
    expect(await screen.findByText(drawnPuzzle.target.name)).toBeTruthy();
    expect(drawnPuzzle.target.name).toContain('Drawn');
    expect(said).toEqual([]);
    await waitFor(() => expect(readArena(seed, arenaCheck(drawnPuzzle))).toBeTruthy());
    expect(readArena(seed, arenaCheck(drawnPuzzle))!.now.hero).toBe(drawnPuzzle.others[0]!.entry.hero);
    // Another league without a draw that day has its own builds.
    fireEvent.click(screen.getByRole('tab', { name: 'Platinum' }));
    expect(await screen.findByText(arenaPuzzle(data, `arena-platinum-${DAY}`)!.target.name)).toBeTruthy();
  });

  it("never shows another puzzle when the draw can't be loaded: it says so, tries again when asked, and practice still works", async () => {
    ladder = async () => { throw new Error('offline'); };
    open(seed);
    expect(await screen.findByText(/Couldn't load the day's opponents/)).toBeTruthy();
    expect(document.querySelector('.arena-room')).toBeNull();
    ladder = file({ [DAY]: { diamond: drawn } });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(drawnPuzzle.target.name)).toBeTruthy();
    cleanup();
    forgetDraws();
    ladder = async () => { throw new Error('offline'); };
    open(seed);
    fireEvent.click(await screen.findByRole('button', { name: 'Practice' }));
    expect(document.querySelector('.arena-room')).toBeTruthy();
  });

  it('days before the first draw and the Random league need no file', () => {
    ladder = async () => { throw new Error('offline'); };
    open(`arena-random-${DAY}`);
    expect(document.querySelector('.arena-room')).toBeTruthy();
    cleanup();
    open(SEED);
    expect(document.querySelector('.arena-room')).toBeTruthy();
  });
});

describe('the breakdown of what each item did', () => {
  it('keeps its room: a full league takes two rows of faces, not three', () => {
    expect([3, 12, 13, 15, 16].map((n) => (twoRows(n) as Record<string, number>)['--per'])).toEqual([6, 6, 7, 8, 8]);
  });

  it('keeps the numbers on the tiles short, so they are not cut off', () => {
    expect(['45.1M', '1.68M', '8.01M', '950K', '26.4M', '3 items', '0.2', '14'].map(tileText)).toEqual(['45M', '1.7M', '8M', '950K', '26M', '3', '0.2', '14']);
  });

  it('adds up copies of an item when there is no room for one tile each', () => {
    const b = { ...fromArenaBuild(all.arena_builds[0]!), placements: [0, 1, 2, 3].map((x) => ({ id: `h${x}`, item: 'plate_helmet', x, y: 0, rotation: 0 as const, supply: false })) };
    const limits = limitsOf(all, 'master')!;
    const loadout = loadoutOf(all, sideOf(all, limits, b));
    const copies = [...loadout.entries.values()].filter((e) => e.def.id === 'plate_helmet').map((e) => e.instanceId);
    const work = Object.fromEntries(copies.map((id) => [id, { damage: 0, healing: 0, block: 100, statuses: { burn: 2 }, moved: 0, uses: 1 }]));
    expect(workRows(all, loadout, work).filter((r) => r.itemId === 'plate_helmet')).toHaveLength(copies.length);
    const [one, ...more] = workRows(all, loadout, work, true).filter((r) => r.itemId === 'plate_helmet');
    expect(more).toEqual([]);
    expect(one!.count).toBe(copies.length);
    expect(one!.did.map((d) => d.text)).toEqual(expect.arrayContaining([String(2 * copies.length), String(100 * copies.length)]));
  });
});
