/**
 * The pages `npm run ui-check` opens, the way a player gets to them, and what it tries there with a real mouse.
 * A new page, box or popout gets a line here in the same change that adds it.
 */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright-core';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { LADDER_URL } from '../../src/ui/state/ladder';
import { TOO_DEAR } from '../../tests/arena-price-codes';
import { sampleLadder } from './ladder-sample';
import { measure, type Problem } from './rules';
import { measureText } from './text-rules';

export interface Screen {
  name: string;
  width: number;
  height: number;
  /** Wide enough that the Build page must fit without scrolling (styles.css: min-width 1481px). */
  locked: boolean;
  /** Shows the phone page: steps at the top, one box under the other. */
  phone: boolean;
}

/** The sizes real players sent screenshots from. `short` is a 1080p laptop at 125% zoom with the browser's bars. */
export const SCREENS: Screen[] = [
  { name: 'wide', width: 1906, height: 925, locked: true, phone: false },
  { name: 'short', width: 1536, height: 695, locked: true, phone: false },
  { name: 'laptop', width: 1366, height: 768, locked: false, phone: false },
  { name: 'phone', width: 390, height: 844, locked: false, phone: true },
  // The narrowest phones still around (most Android phones are 360 to 412 wide).
  { name: 'small-phone', width: 360, height: 640, locked: false, phone: true },
];

export interface Shot {
  /** Used for the picture's file name and in the known list. */
  name: string;
  problems: Problem[];
}

type Take = (name: string, opts?: { locked?: boolean; extra?: Problem[] }) => Promise<void>;

const GEAR_VIEW = 'og-sim/box-view/gear';

/** What the browser remembers before the page opens: a returning player with the example build and everything owned. */
export const returning = (gear: 'compact' | 'list', settings: Record<string, unknown> = {}): Record<string, string> => ({
  'og-sim/guide-done': '1',
  'og-sim/last-build': 'example',
  'og-sim/settings': JSON.stringify({ maxEverything: true, ...settings }),
  [GEAR_VIEW]: gear,
});

const settle = async (page: Page) => {
  await page.waitForTimeout(250);
  await page.evaluate(() => Promise.all([...document.images].filter((i) => !i.complete).map((i) => new Promise((ok) => ((i.onload = ok), (i.onerror = ok))))));
};

/** Every place a slot's popout can be opened from on the Build page. */
const SLOTS = '.slot-host .slot-tile:visible';
const POPOUT = '.slot-popout:visible';

const box = async (page: Page, sel: string) => {
  const b = await page.locator(sel).first().boundingBox();
  if (!b) throw new Error(`${sel} is not on the page`);
  return b;
};

/** Moves like an unhurried hand: about a second for the whole way, in small steps. */
async function glide(page: Page, from: [number, number], to: [number, number]) {
  const steps = 20;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps);
    await page.waitForTimeout(45);
  }
}

/** Fill the pet, skin and link slots by clicking, so the page is looked at full, not empty. */
async function fillSlots(page: Page) {
  for (const group of ['Pet slots', 'Skin slots']) {
    const n = await page.locator(`[aria-label="${group}"] .slot-tile`).count();
    for (let i = 0; i < n; i++) {
      await page.locator(`[aria-label="${group}"] .slot-tile`).nth(i).click();
      const picks = page.locator(`${POPOUT} .gear-pic:not([disabled]):not(.gear-pic-none):not(.picked)`);
      if (await picks.count()) await picks.nth(Math.min(i * 2, (await picks.count()) - 1)).click();
      await page.keyboard.press('Escape');
    }
  }
  await page.mouse.move(5, 5);
}

/** Opens each slot's popout, checks that it's on screen, that the mouse can reach its far corner, and that it closes again. */
async function tryPopouts(page: Page, screen: Screen, take: Take) {
  const n = await page.locator(SLOTS).count();
  const seen = new Set<string>();
  for (let i = 0; i < n; i++) {
    const slot = page.locator(SLOTS).nth(i);
    const s = await slot.boundingBox();
    if (!s || (await slot.isDisabled())) continue;
    const group = (await slot.evaluate((el) => el.closest('.slot-tiles')?.getAttribute('aria-label'))) ?? 'Slots';
    const what = `${group} ${i + 1}`;
    const from: [number, number] = [s.x + s.width / 2, s.y + s.height / 2];
    await page.mouse.move(...from);
    await slot.click();
    await page.waitForTimeout(120);
    if (!(await page.locator(POPOUT).count())) continue;
    const p = await box(page, POPOUT);
    const extra: Problem[] = [];
    if (screen.width > 820) {
      // The far bottom corner is the longest way across, and the way that has failed before.
      const farX = p.x > from[0] ? p.x + p.width - 12 : p.x + 12;
      const to: [number, number] = [Math.min(farX, screen.width - 4), Math.min(p.y + p.height - 12, screen.height - 4)];
      // Closing waits 0.6 s. On a busy machine the mouse itself can take longer than that, so it has to fail twice.
      for (let go = 0; go < 2; go++) {
        if (go) {
          // The mouse ended over the bag, whose item's details cover the slot: out of the way first, or it lands on them and they stay (2027-01-02).
          await page.mouse.move(screen.width / 2, 4);
          await page.waitForTimeout(600);
          await page.mouse.move(...from);
          await slot.click();
          await page.waitForTimeout(120);
        }
        await glide(page, from, to);
        await page.waitForTimeout(800);
        if (await page.locator(POPOUT).count()) break;
      }
      if (!(await page.locator(POPOUT).count())) extra.push({ rule: 'popout-closes', what, detail: 'closed while the mouse was on its way to it' });
    }
    // One picture per kind of slot is enough to look at; a slot whose popout fails or leaves the window always gets one.
    const past = p.x < -1 || p.y < -1 || p.x + p.width > screen.width + 1 || p.y + p.height > screen.height + 1;
    if (!seen.has(group) || extra.length || past) {
      if (extra.length) {
        await page.mouse.move(screen.width / 2, 4);
        await page.waitForTimeout(600);
        await slot.click();
      }
      await take(`build-${group.toLowerCase().replace(/ slots$/, '').replace(/\W+/g, '-')}-open${extra.length || past ? `-${i + 1}` : ''}`, { extra });
      seen.add(group);
    }
    if (screen.width > 820 && !extra.length) {
      await page.mouse.move(screen.width / 2, 4);
      await page.waitForTimeout(1100);
      if (await page.locator(POPOUT).count()) await take(`build-popout-stuck-${i + 1}`, { extra: [{ rule: 'popout-stuck', what, detail: 'still open a second after the mouse left' }] });
    }
    // A click anywhere else closes it at once, without waiting for the mouse-leave delay.
    await page.keyboard.press('Escape');
    await slot.click();
    if (await page.locator(POPOUT).count()) {
      const q = await box(page, POPOUT);
      // Just past the box's own edge, in its unseen margin: that's outside too.
      const y = q.y > 14 ? q.y - 8 : q.y + q.height + 8;
      await page.mouse.click(q.x + q.width / 2, y);
      await page.waitForTimeout(60);
      if (await page.locator(POPOUT).count()) await take(`build-popout-outside-click-${i + 1}`, { extra: [{ rule: 'popout-stuck', what, detail: 'still open after a click outside it' }] });
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(60);
  }
}

/** Clear all asks right at its button; a click elsewhere takes nothing out. */
async function tryClear(page: Page, take: Take) {
  const button = page.locator('.bag-tools').getByRole('button', { name: 'Clear all' });
  const items = await page.locator('.bag .item-cell').count();
  await button.click();
  const mid = (b: { x: number; y: number; width: number; height: number }) => [b.x + b.width / 2, b.y + b.height / 2] as const;
  const [ax, ay] = mid((await button.boundingBox())!);
  const [bx, by] = mid((await page.getByRole('dialog', { name: 'Clear the bag?' }).getByRole('button', { name: 'Clear all' }).boundingBox())!);
  const far = Math.hypot(ax - bx, ay - by);
  await take('build-clear-all', { extra: far > 60 ? [{ rule: 'far-confirm', what: 'Clear all', detail: `${Math.round(far)}px away` }] : [] });
  await page.mouse.click(5, 5);
  if ((await page.getByRole('dialog', { name: 'Clear the bag?' }).count()) || (await page.locator('.bag .item-cell').count()) !== items) throw new Error('A click beside the Clear all question should only close it');
}

/** Pin one item and hover another: both cards are readable, with the sidebar and without it. */
async function tryCompare(page: Page, screen: Screen, name: string, take: Take) {
  await page.locator('.bag .item-cell[title^="Primal Flame"], .bag .item-cell').first().click();
  await page.getByRole('button', { name: /^Pin .* to compare$/ }).click();
  await page.locator('.bag .item-cell[title^="Gloves of Plague"], .bag .item-cell[title^="Hunter"]').first().click();
  await page.waitForTimeout(200);
  const extra: Problem[] = [];
  const cards = page.locator('.item-dock.compare > .item-drawer');
  if ((await cards.count()) !== 2) extra.push({ rule: 'narrow-compare', what: 'comparing', detail: `${await cards.count()} cards instead of 2` });
  for (let i = 0; i < (await cards.count()); i++) {
    const c = (await cards.nth(i).boundingBox())!;
    if (c.width < 210 || c.height < 120) extra.push({ rule: 'narrow-compare', what: `card ${i + 1}`, detail: `${Math.round(c.width)}×${Math.round(c.height)}px` });
    const under = await cards.nth(i).evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el.querySelector('h2')!);
      return range.getBoundingClientRect().right - el.querySelector('.idr-pin')!.getBoundingClientRect().left;
    });
    if (under > 0) extra.push({ rule: 'narrow-compare', what: `card ${i + 1} name`, detail: `${Math.round(under)}px under the pin` });
  }
  if (!screen.locked) await page.locator('.item-dock').scrollIntoViewIfNeeded();
  await take(name, { locked: screen.locked, extra });
  await page.locator('.idr-pin.on').click();
  await page.keyboard.press('Escape');
  await page.mouse.move(5, 5);
}

/** One class's items all show at once (the owner, 2026-12-24); two classes (Double Up) may scroll. */
async function itemsFit(page: Page): Promise<Problem[]> {
  await settle(page);
  const { hidden, size } = await page.locator('.items-box .list.compact').evaluate((el) => ({ hidden: el.scrollHeight - el.clientHeight, size: el.querySelector('.list-row')!.clientWidth }));
  return hidden > 1 ? [{ rule: 'items-scroll', what: 'Items', detail: `${hidden}px of the list is out of sight, pictures ${size}px` }] : [];
}

/** On a wide window every column of the Build page reaches the bottom (tester, 2026-12-25: "empty space everywhere"). */
async function fillsWindow(page: Page): Promise<Problem[]> {
  await settle(page);
  const { height } = page.viewportSize()!;
  const ends = await page.evaluate(() => ['.bag-box > .panel', '.setup-gear > .panel', '.items-box > .panel'].map((s) => document.querySelector(s)?.getBoundingClientRect().bottom ?? 0));
  const [bag, gear, items] = ends as [number, number, number];
  // A Gear list lies under the bag, compact Gear beside it.
  return ([['the bag side', Math.max(bag, gear)], ['Gear', gear], ['Items', items]] as const)
    .filter(([, end]) => height - end > 24)
    .map(([what, end]): Problem => ({ rule: 'dead-space', what, detail: `ends ${Math.round(height - end)}px above the bottom of the window` }));
}

/** Select an item in the bag: the bag stays where it is and the details don't cover it. */
async function tryBag(page: Page, screen: Screen, take: Take) {
  const extra: Problem[] = [];
  await page.locator('.bag').first().scrollIntoViewIfNeeded(); // or the click scrolls the page, and the bag "moves"
  const before = await box(page, '.bag');
  await page.locator('.bag .item-cell').first().click();
  await page.waitForTimeout(500);
  const after = await box(page, '.bag');
  const moved = Math.max(Math.abs(after.x - before.x), Math.abs(after.y - before.y));
  if (moved > 1) extra.push({ rule: 'bag-moves', what: 'selecting an item', detail: `the bag moved ${Math.round(moved)}px` });
  const details = page.locator('.item-float > .panel:visible, .item-panel.has-item:visible').first();
  const d = (await details.count()) ? await details.boundingBox() : null;
  if (d && screen.width > 820) {
    const wide = Math.min(d.x + d.width, after.x + after.width) - Math.max(d.x, after.x);
    const tall = Math.min(d.y + d.height, after.y + after.height) - Math.max(d.y, after.y);
    if (wide > 1 && tall > 1) extra.push({ rule: 'covers-bag', what: 'item details', detail: `${Math.round(wide)}×${Math.round(tall)}px of the bag` });
  }
  await take('build-item-selected', { extra });
  // The other dots at their biggest (Discord suggestion, 2027-01-02).
  const dots = (shape: string, size: string) => page.evaluate(([s, z]) => ((document.documentElement.dataset.dots = s), document.documentElement.style.setProperty('--dot', z!)), [shape, size]);
  for (const shape of ['square', 'diamond']) {
    await dots(shape, '1.6');
    await take(`build-dots-${shape}`);
  }
  await dots('circle', '1');
  await page.keyboard.press('Escape');
}

/** Folding the Bag box away and opening it again leaves the bag at its size (Discord report, 2026-12-28). */
async function tryFold(page: Page, take: Take) {
  const before = await box(page, '.bag');
  const fold = page.locator('.bag-box > .panel > .panel-head .chevron').first();
  await fold.click();
  await page.waitForTimeout(200);
  await fold.click();
  await page.waitForTimeout(500);
  const after = await box(page, '.bag');
  const off = Math.abs(after.width - before.width);
  await take('build-bag-folded', { extra: off > 1 ? [{ rule: 'bag-moves', what: 'folding the Bag box and back', detail: `the bag was ${Math.round(before.width)}px wide, now ${Math.round(after.width)}px` }] : [] });
}

/** A held item is as big as the same item in the bag, and turning it keeps it at the pointer. */
async function tryHold(page: Page, screen: Screen, take: Take) {
  if (screen.phone) return;
  const cell = await box(page, '.bag .item-cell');
  const [x, y] = [cell.x + 5, cell.y + cell.height - 8];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y + 10, { steps: 4 });
  await page.keyboard.press('Space');
  await page.waitForTimeout(500);
  const tile = await box(page, '.drag-cell');
  const held = await box(page, '.drag-turn');
  const extra: Problem[] = [];
  if (Math.abs(tile.width - cell.width) > 1) extra.push({ rule: 'bag-moves', what: 'a held item', detail: `its squares are ${Math.round(tile.width)}px, the bag's ${Math.round(cell.width)}px` });
  const inside = x + 30 >= held.x - 1 && x + 30 <= held.x + held.width + 1 && y + 10 >= held.y - 1 && y + 10 <= held.y + held.height + 1;
  if (!inside) extra.push({ rule: 'bag-moves', what: 'a held item after a turn', detail: 'it jumped away from the pointer' });
  await take('build-holding', { extra });
  // Put back, then let go of: the next steps start with nothing selected.
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
}

/** A game screenshot with pets over the bag: what's found, then the build it makes. */
async function tryScreenshot(page: Page, screen: Screen, take: Take) {
  await page.locator('.picker-actions').getByRole('button', { name: 'Import' }).click();
  await page.getByRole('button', { name: 'From a screenshot' }).click();
  await page.locator('.shot-import input[type=file]').setInputFiles(join(import.meta.dirname, '../../tests/fixtures/screenshots/arena-pets.jpg'));
  await page.locator('.shot-pet').nth(2).waitFor({ timeout: 60000 });
  await take('screenshot-read');
  await page.getByRole('dialog').getByRole('button', { name: /^Put / }).click();
  await page.waitForTimeout(600);
  await take('screenshot-imported', { locked: screen.locked });
}

/** Boxes a player moved: the item list on the left, item details under the bag, a line dragged, a box folded. */
export async function arranged(page: Page, screen: Screen, take: Take) {
  if (!screen.locked) return;
  const middle = async (name: string) => {
    const b = await page.getByRole('button', { name, exact: true }).boundingBox();
    if (!b) throw new Error(`${name} is not on the page`);
    return { ...b, cx: b.x + b.width / 2, cy: b.y + b.height / 2 };
  };
  const drag = async (from: { cx: number; cy: number }, x: number, y: number, shot?: string) => {
    await page.mouse.move(from.cx, from.cy);
    await page.mouse.down();
    await page.mouse.move(from.cx, from.cy + 12, { steps: 2 });
    await page.mouse.move(x, y, { steps: 6 });
    if (shot) await take(shot);
    await page.mouse.up();
    await page.waitForTimeout(250);
  };
  await page.getByRole('button', { name: 'Arrange the boxes' }).click();
  await take('arrange', { locked: true });
  const main = await box(page, '.main.build');
  const items = await middle('Move Items');
  await drag(items, main.x + 4, items.cy, 'arrange-dragging');
  const bag = await middle('Move Bag');
  await drag(await middle('Give Item details a box'), bag.cx, bag.y + bag.height - 16);
  await take('arrange-moved', { locked: true });
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  // The blessings' tiles are the last thing in the Hero box: it keeps room for them whatever moves (2027-01-02).
  const hero = await page.locator('.setup-hero > .panel').evaluate((el) => el.scrollHeight - el.clientHeight);
  await take('arranged', { locked: true, extra: hero > 1 ? [{ rule: 'cut-off', what: 'Hero box', detail: `its last ${hero}px are out of sight` }] : [] });
  const now = await box(page, '.build-items');
  if (now.x > main.x + 2) throw new Error('the item list did not go to the left');
  // Coming back later (owner, 2026-12-29: after a reload the boxes were empty).
  await page.reload();
  await page.waitForSelector('.bag .item-cell');
  await page.waitForTimeout(400);
  await take('arranged-reloaded', { locked: true });
  const back = await box(page, '.build-items');
  if (Math.abs(back.x - now.x) > 2 || Math.abs(back.width - now.width) > 2) throw new Error('the boxes are not where they were before the reload');
  await page.locator('.bag .item-cell').first().hover();
  await page.waitForTimeout(400);
  await take('arranged-details', { locked: true });
  // Put in from the list: the box shows it at once (Discord suggestion, 2027-01-02).
  await page.locator('.bag .item-cell').first().click();
  await page.keyboard.press('Delete');
  const put = page.locator('.build-items .list-row, .build-items .shop-tile').first();
  await put.click();
  await page.waitForTimeout(300);
  if (!(await page.locator('.item-panel .item-drawer').count())) throw new Error('an item put in does not show its details');
  const tint = (await box(page, '.build-details .idr-head')).y - (await box(page, '.build-details > .panel')).y;
  await take('arranged-put-in', { locked: true, extra: tint > 2 ? [{ rule: 'uneven', what: 'the item details', detail: `${Math.round(tint)}px over the name without its rarity's tint` }] : [] });
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.locator('.setup-pets .slot-tile').first().click();
  await page.waitForTimeout(300);
  await take('arranged-pet-open', { locked: true });
  await page.keyboard.press('Escape');
  await page.locator('.setup-hero .chevron').first().click();
  await take('arranged-folded', { locked: true });
  await page.locator('.setup-hero .chevron').first().click();
  await page.getByRole('radio', { name: 'Gear list view' }).or(page.locator('.setup-gear .view-toggle button').first()).first().click();
  await take('arranged-gear-list', { locked: true });
  // Without a box of their own the details float, clear of the bag and the item list.
  await page.getByRole('button', { name: 'Arrange the boxes' }).click();
  await page.getByRole('button', { name: 'No box for Item details' }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.locator('.bag .item-cell').first().hover();
  await page.waitForTimeout(400);
  const float = await box(page, '.item-float > .panel');
  const extra: Problem[] = [];
  for (const sel of ['.build-bag', '.build-items']) {
    const b = await box(page, sel);
    if (float.x < b.x + b.width && b.x < float.x + float.width) extra.push({ rule: 'covers-bag', what: 'the item details', detail: `they lie over ${sel}` });
  }
  await take('arranged-details-floating', { locked: true, extra });
  await page.getByRole('button', { name: 'Arrange the boxes' }).click();
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await page.mouse.move(2, 2);
  await take('arrange-reset', { locked: true });
}

/** The puzzles' boxes, moved the same way (Discord suggestion, 2027-01-02): the shop to the left, the item's details to the right of the bag. */
export async function arrangedPuzzles(page: Page, screen: Screen, take: Take) {
  const button = page.getByRole('button', { name: 'Arrange the boxes' });
  await page.route(LADDER_URL, (r) => r.fulfill({ status: 404, body: '' }));
  for (const [name, seed, moved] of [['random', 'r-2', 'score'], ['arena', 'arena-diamond-2026-12-31', 'items']] as const) {
    const open = async () => {
      await page.evaluate((h) => (location.hash = h), `#puzzle=${seed}`);
      await page.reload();
      await page.locator('.puzzle-bag .bag').waitFor();
      await page.waitForTimeout(400);
    };
    await open();
    if (!screen.locked || screen.width < 1481) {
      if (await button.count()) throw new Error('the puzzle can be arranged in a window too narrow for it');
      continue;
    }
    const before = await box(page, '.puzzle-bag');
    await button.click();
    const same = await box(page, '.puzzle-bag');
    const jumped = Math.max(Math.abs(same.x - before.x), Math.abs(same.y - before.y), Math.abs(same.width - before.width));
    await take(`arrange-${name}`, { locked: true, extra: jumped > 3 ? [{ rule: 'bag-moves', what: 'starting to arrange', detail: `the bag's box moved ${Math.round(jumped)}px` }] : [] });
    const grab = async (label: string, to: (b: { x: number; y: number; width: number; height: number }) => [number, number], over: string) => {
      const from = (await page.getByRole('button', { name: label, exact: true }).boundingBox())!;
      const [x, y] = to(await box(page, over));
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(x, y, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(250);
    };
    if (moved === 'items') await grab('Move Items', (f) => [f.x + 4, f.y + f.height / 2], '.puzzle-frame');
    // Four columns only where there's room for them: in a smaller window the shop's pictures would get too small to see.
    if (moved !== 'items' || screen.width >= 1700) await grab('Move Breakdown and item', (b) => [b.x + b.width - 12, b.y + b.height / 2], '.puzzle-bag');
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await take(`arranged-${name}`, { locked: true });
    await page.locator('.puzzle-bag').locator('.item-cell, .stored-item').first().click();
    await take(`arranged-${name}-item`, { locked: true });
    const at = await box(page, '.puzzle-bag');
    await open();
    const back = await box(page, '.puzzle-bag');
    await take(`arranged-${name}-reloaded`, { locked: true, extra: Math.abs(back.x - at.x) > 2 || Math.abs(back.width - at.width) > 2 ? [{ rule: 'puzzle', what: 'arranged boxes', detail: "aren't where they were before the reload" }] : [] });
    await button.click();
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await page.mouse.move(2, 2);
    await take(`arrange-${name}-reset`, { locked: true });
  }
}

/**
 * Hides or shows the sidebar beside the page, and waits until it's done. Halfway, the page has to be between its two
 * places: once only the sidebar moved and every box jumped (Discord suggestion, 2027-01-02).
 */
async function turnSidebar(page: Page, name: 'Hide sidebar' | 'Show sidebar'): Promise<Problem[]> {
  const left = () => page.locator('.shell > .content').evaluate((el) => el.getBoundingClientRect().left);
  const before = await left();
  await page.getByRole('button', { name }).click();
  const halfway = await page.evaluate(() => {
    const move = document.querySelector('.shell')!.getAnimations()[0];
    if (!move) return null;
    move.pause();
    move.currentTime = Number(move.effect!.getComputedTiming().duration) / 2;
    const at = document.querySelector('.shell > .content')!.getBoundingClientRect().left;
    move.play();
    return at;
  });
  await page.locator('.sidebar.leaving').waitFor({ state: 'detached' });
  await page.waitForFunction(() => !document.querySelector('.shell')!.getAnimations().length);
  const after = await left();
  const slides = halfway !== null && halfway > Math.min(before, after) + 20 && halfway < Math.max(before, after) - 20;
  return slides ? [] : [{ rule: 'jumps', what: name, detail: `the page jumps from ${before} to ${after}px (halfway: ${halfway})` }];
}

/** Go to a page through the sidebar's two lists (or, on phones, its menu, which closes after each pick). */
async function goTo(page: Page, mode: string, label?: string) {
  const nav = page.getByRole('navigation', { name: 'Sections' });
  const menu = async () => {
    // The menu that is still sliding away isn't one to click in.
    await page.locator('.sidebar.leaving').waitFor({ state: 'detached' });
    if (!(await nav.isVisible())) await page.getByRole('button', { name: 'Menu' }).click();
  };
  await menu();
  await nav.getByRole('button', { name: mode, exact: true }).click();
  if (!label) return;
  await menu();
  await nav.getByRole('list', { name: 'Pages' }).getByRole('button', { name: label, exact: true }).click();
}

/** A hero's popup on the Profile page, with all 5 blessings filled in, so every row can be read. */
async function heroPopup(page: Page, take: Take) {
  await page.locator('.hero-tile .hero-portrait').first().click();
  const popup = page.locator('.hero-popup');
  await popup.waitFor();
  await take('profile-hero-not-owned');
  await popup.getByRole('combobox', { name: / stars$/ }).selectOption('3');
  const add = popup.getByRole('button', { name: 'Add blessing' });
  while (await add.isEnabled()) await add.click();
  // The longest possible values ("10.5 ~ 12"), with a value that isn't one of them: they stand clear of the Max button.
  await popup.locator('.blessing-row .rarity-pick .ps-button, .blessing-row .rarity-pick.ps-button').last().click();
  await page.getByRole('option', { name: 'Mythic' }).last().click();
  await popup.getByLabel('Blessing value', { exact: true }).last().fill('1');
  const texts = await popup.locator('.hero-skill .panel-note:visible').count();
  await take('profile-hero-open', { extra: texts ? [] : [{ rule: 'page-error', what: 'hero skills', detail: 'their texts are gone' }] });
  // The names stay readable while a list hangs from the row.
  await popup.locator('.blessing-row .ps-button').first().click();
  await take('profile-blessing-list');
  await page.locator('.hero-popup-head h2').click();
  // The blessings from a screenshot: the empty window, then what was read.
  await popup.getByRole('button', { name: 'From screenshot' }).click();
  await take('profile-blessing-import');
  await page.getByLabel('Screenshot file').setInputFiles(join(import.meta.dirname, '../../tests/fixtures/screenshots/blessings/bjorn.jpg'));
  await page.locator('.blessing-shot-rows').waitFor();
  await take('profile-blessing-import-read');
  await page.getByRole('dialog', { name: /blessings from a screenshot/ }).getByRole('button', { name: 'Cancel' }).click();
  await popup.getByRole('button', { name: 'Close' }).click();
}

/** The lists that open from a button: the Checks list and the item list's Sort menu with its submenu. */
async function tryMenus(page: Page, take: Take) {
  const checks = page.locator('.checks-pill');
  if (await checks.count()) {
    await checks.click();
    await take('build-checks-open');
    await checks.click();
  }
  const sort = page.locator('.sort-menu button').first();
  if (await sort.count()) {
    await sort.click();
    const more = page.locator('.sort-menu .menu button', { hasText: 'Rarity' }).first();
    if (await more.count()) await more.hover();
    await take('build-sort-open');
    await page.keyboard.press('Escape');
    await page.mouse.move(5, 5);
  }
}

/** The Battle page's opponent: every slot opens on screen, and its pet's stars can be changed there. */
async function tryOpponent(page: Page, screen: Screen, take: Take) {
  await page.locator('select[aria-label="Opponent build"]:visible').selectOption('b:example');
  const foe = page.locator('.foe-setup');
  await foe.waitFor();
  await take('battle-arena');
  const extra: Problem[] = [];
  // An item taken out here to try that: Keep it / Undo come into the row of buttons, so what's under the bag stays (tester, 2027-01-01).
  const side = page.locator('.panel:visible', { has: foe });
  const top = async () => (await foe.boundingBox())!.y + (await page.evaluate(() => scrollY));
  const was = await top();
  await side.locator('.bag .item-cell').last().click();
  const undo = side.getByRole('button', { name: 'Undo' });
  await page.keyboard.press('Delete');
  if (Math.abs((await top()) - was) > 1) extra.push({ rule: 'shifts', what: 'trying something in a bag on the Battle page', detail: `what is under the bag moved by ${Math.round((await top()) - was)}px` });
  await take('battle-try-out', { extra: extra.splice(0) });
  await undo.click();
  const groups = await foe.locator('.slot-tiles').count();
  for (let i = 0; i < groups; i++) {
    const tiles = foe.locator('.slot-tiles').nth(i);
    const what = (await tiles.getAttribute('aria-label')) ?? `Slots ${i + 1}`;
    await tiles.locator('.slot-tile').first().click();
    if (!(await page.locator(POPOUT).count())) continue;
    if (what === 'Pet slots') {
      // One that puts items in the bag, for the Pet spawns switch under it on the Build page.
      await page.locator(`${POPOUT} .gear-pic[title^="Venomous Spider"]:not([disabled])`).first().click();
      await page.getByRole('radiogroup', { name: 'Pet stars' }).getByRole('radio', { name: '3★' }).click();
      if ((await tiles.locator('.pic-stars').first().textContent()) !== '★3') extra.push({ rule: 'page-error', what: 'opponent pet stars', detail: 'picking 3★ changed nothing' });
    }
    await take(`battle-opponent-${what.toLowerCase().replace(/ slots?$/, '').replace(/\W+/g, '-')}`, { extra: extra.splice(0) });
    await page.keyboard.press('Escape');
  }
  await foe.locator('.blessing-line, .blessing-slots.on-page .blessing-slot').first().click();
  await take('battle-opponent-blessings');
  await page.keyboard.press('Escape');
  if (!screen.phone) return;
  await page.getByRole('button', { name: 'Edit the opponent on the Build page' }).click();
  const spawns = page.getByLabel('Pet spawns');
  if (await spawns.count()) await spawns.scrollIntoViewIfNeeded();
  await take('opponent-build-page', { extra: (await page.locator('.bag:visible').count()) && (await spawns.count()) ? [] : [{ rule: 'page-error', what: 'opponent build page', detail: 'the bag or its Pet spawns switch is missing' }] });
}

/** The Raid pages: the greyed Pets box on Build, the boss's box, then a run's damage with its lowest and highest run. */
export async function raidResult(page: Page, screen: Screen, take: Take) {
  await page.waitForSelector('.bag', { state: 'attached' });
  await goTo(page, 'Raid', 'Build');
  if (screen.phone) await page.locator('nav.steps button', { hasText: 'Pets' }).click();
  await page.locator('.pets-off:visible').scrollIntoViewIfNeeded();
  await take('raid-build-no-pets');
  await goTo(page, 'Raid', 'Battle');
  if (screen.phone) await page.locator('nav.steps button', { hasText: 'Opponent' }).click();
  const boss = page.getByText('How hard it hits').first();
  await boss.waitFor();
  await boss.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await take('raid-boss');
  await page.locator('button.attack-chip:visible', { hasText: 'Rampaging Claw' }).click();
  await page.locator('.attack-facts:visible', { hasText: 'Cast time' }).waitFor();
  await take('raid-boss-weapon');
  await page.locator('button.attack-chip:visible', { hasText: 'Rampaging Claw' }).click();
  if (screen.phone) await page.locator('nav.steps button', { hasText: 'Fight' }).click();
  await page.locator('input[aria-label="Runs"]:visible').fill('100');
  await page.getByRole('button', { name: 'Run 100 battles' }).click();
  const range = page.locator('.stat-range:visible');
  await range.waitFor({ timeout: 60000 });
  await range.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await take('raid-result');
}

/** Phones go through the pages step by step, with the buttons at the top. */
async function phoneTour(page: Page, take: Take) {
  const steps = page.locator('nav.steps button');
  await steps.first().waitFor();
  for (let i = 0; i < (await steps.count()); i++) {
    const label = (await steps.nth(i).innerText()).replace(/^\d+\. /, '');
    await steps.nth(i).click();
    await take(`step-${label.toLowerCase().replace(/\W+/g, '-')}`);
    const blessings = page.locator('.setup-hero .blessing-slots.on-page .blessing-slot:visible').first();
    if (await blessings.count()) {
      await blessings.click();
      await page.locator('.blessing-group .chip:enabled').first().click();
      await take('blessings-open');
      await page.keyboard.press('Escape');
    }
    if (label.startsWith('Items')) {
      const extra = await itemsFit(page);
      await page.locator('.items-box .list').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await take('step-items-list', { extra });
    }
  }
  await goTo(page, 'Profile');
  await take('profile');
  await heroPopup(page, take);
}

/** Everything the check does on one screen size. `take` measures and photographs what's on screen now. */
export async function tour(page: Page, screen: Screen, take: Take) {
  if (screen.phone) {
    await phoneTour(page, take);
    await page.locator('nav.steps button', { hasText: 'Items & bag' }).click();
    await tryClear(page, take);
    await tryCompare(page, screen, 'step-items-compare', take);
    await page.getByRole('button', { name: 'Menu' }).click();
    await take('menu');
    await page.getByRole('button', { name: 'Hide sidebar' }).click();
    await goTo(page, 'Arena', 'Battle');
    await page.locator('nav.steps button', { hasText: 'Opponent' }).click();
    return tryOpponent(page, screen, take);
  }
  const build = { locked: screen.locked };
  await page.waitForSelector('.bag .item-cell');
  await fillSlots(page);
  await take('build', { ...build, extra: [...(await itemsFit(page)), ...(screen.locked ? await fillsWindow(page) : [])] });
  await tryPopouts(page, screen, (n, o) => take(n, { ...build, ...o }));
  await tryBag(page, screen, (n, o) => take(n, { ...build, ...o }));
  await tryHold(page, screen, (n, o) => take(n, { ...build, ...o }));
  await tryFold(page, (n, o) => take(n, { ...build, ...o }));
  await tryClear(page, (n, o) => take(n, { ...build, ...o }));
  await tryCompare(page, screen, 'build-compare', take);
  await tryMenus(page, (n) => take(n, build));
  await take('build-no-sidebar', { ...build, extra: await turnSidebar(page, 'Hide sidebar') });
  await tryCompare(page, screen, 'build-compare-no-sidebar', take);
  // The strip changes mode with one click and stays on the same page.
  const strip = page.getByRole('navigation', { name: 'Sections' });
  await strip.getByRole('button', { name: 'Battle' }).click();
  await strip.getByRole('button', { name: 'Arena' }).click();
  await take('battle-no-sidebar');
  await strip.getByRole('button', { name: 'Chapters' }).click();
  await strip.getByRole('button', { name: 'Build' }).click();
  const shown = await turnSidebar(page, 'Show sidebar');
  // With the keyboard in the bag: the line goes round its slots and keeps off the storage (Discord suggestion, 2027-01-02).
  await page.locator('.bag:visible').first().focus();
  await page.keyboard.press('ArrowRight');
  await take('build-bag-keys', { ...build, extra: shown });

  await goTo(page, 'Profile');
  await take('profile');
  await heroPopup(page, take);
  await goTo(page, 'Chapters', 'Battle');
  await take('battle');
  await goTo(page, 'Arena', 'Battle');
  await tryOpponent(page, screen, take);
  await goTo(page, 'Chapters', 'Optimize');
  await take('optimize');
  await goTo(page, 'Double Up', 'Build');
  await take('build-two-heroes', build);
}

/** An item moved over others, the check about it and its way there; two heroes; the settings as a code (players, 2026-12-30). */
export async function checksAndShare(page: Page, screen: Screen, take: Take) {
  const phone = screen.phone;
  const step = async (name: string) => phone && page.locator('nav.steps button', { hasText: name }).click();
  await page.waitForSelector('.bag', { state: 'attached' });
  await step('Items & bag');
  await page.locator('.bag').first().scrollIntoViewIfNeeded();
  const cell = page.locator('.bag .item-cell').first();
  await cell.click();
  const before = await box(page, '.bag');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(300);
  const after = await box(page, '.bag');
  const moved = Math.max(...(['x', 'y', 'width', 'height'] as const).map((k) => Math.abs(after[k] - before[k])));
  await take('build-moved-up', { extra: moved > 1 ? [{ rule: 'bag-moves', what: 'an item moved to the top', detail: `the bag moved or grew ${Math.round(moved)}px` }] : [] });
  await page.getByRole('button', { name: 'Show Checks' }).click();
  await take('build-checks');
  await page.getByRole('button', { name: 'Show me where' }).first().click();
  await page.locator('.shown-here').waitFor();
  await take('build-check-shown');
  await page.keyboard.press('Escape');
  await page.mouse.move(2, 2);
  await page.waitForTimeout(400);
  await goTo(page, 'Testing', 'Build');
  await step('Hero');
  // Open the second hero's list and take the first one that may play.
  await page.getByLabel('Second hero').getByRole('listitem').click();
  await take('two-heroes-list');
  await page.getByRole('dialog', { name: 'Pick the second hero' }).getByRole('option', { name: 'Rebecca' }).click();
  await page.keyboard.press('Escape');
  await page.mouse.move(2, 2);
  await take('two-heroes');
  // With all their blessings, as small tiles in the Hero box (Discord suggestion, 2027-01-02). Phones list them in full.
  if (!phone) {
    for (const line of await page.locator('.setup-hero .blessing-line').all()) {
      await line.click();
      const pop = page.locator('.blessing-pop:visible');
      for (let i = 0; i < 5; i++) {
        const free = pop.getByRole('tab', { name: '+ Empty slot' }).first();
        if (!(await free.count())) break;
        await free.click();
        await pop.locator('.blessing-group .chip:enabled').nth(i).click();
        await pop.locator('.rarity-chips .chip').last().click();
      }
      await page.keyboard.press('Escape');
      await pop.waitFor({ state: 'hidden' });
    }
    await page.mouse.move(2, 2);
    // As much room beside the tiles as over them: once a button's own padding took the width their numbers need (2027-01-02).
    const [over, beside] = await page.locator('.setup-hero .blessing-line').first().evaluate((el) => [getComputedStyle(el).paddingTop, getComputedStyle(el).paddingLeft].map(parseFloat) as [number, number]);
    await take('two-heroes-blessings', { extra: beside > over + 1 ? [{ rule: 'uneven', what: 'the blessing tiles', detail: `${beside}px beside them, ${over}px over them` }] : [] });
  }
  if (phone) await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('region', { name: 'Share settings' }).scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Copy mine' }).click();
  await page.waitForTimeout(150);
  await take('settings-share');
}

/** Saved builds of every game mode, with names as long as players give them. */
const LONG_NAME = 'Meow Mage Final Raid with Ice Dogs and the Golden Hammer';
export const manyBuilds: Record<string, string> = Object.fromEntries(
  ([[LONG_NAME, 'raid'], ['Raven Final Raid', 'raid'], ['Blizzard - No Mirror', 'arena'], ['Erwen - Burst', 'chapter'], ['Rose - Poison', 'endless'], ['Freeze Loop - Ice Dogs', 'double_up'], ['Mystic Raven 1', 'testing'], ['Trying things', '']] as const).map(([name, mode]) => [
    `og-sim/build/${name}`,
    `version: 14\nname: ${name}\n${mode ? `game_mode: ${mode}\n` : ''}hero: erwen\ngear: { weapon: { id: spiral_spear, rarity: common, tier: 0, level: 1 } }\nplacements: [{ id: "rock#1", item: rock, x: 2, y: 1 }]\n`,
  ]),
);

/**
 * The build list (Discord suggestions, 2026-12-31): a long name can be read in the bar with changes not saved yet, every mode has its
 * heading, the bag pictures stay inside the window, and on a phone the page behind the open list stands still.
 */
export async function buildList(page: Page, screen: Screen, take: Take) {
  const phone = screen.phone;
  await page.waitForSelector('.bag', { state: 'attached' });
  if (phone) await page.locator('nav.steps button', { hasText: 'Items' }).click();
  const button = page.locator('.picker-button:visible').first();
  const list = page.getByRole('listbox', { name: 'Saved builds' });
  await button.click();
  await list.getByRole('button', { name: LONG_NAME, exact: true }).click();
  await button.getByText(LONG_NAME).waitFor();
  await page.locator('.items-box .list-row').first().click();
  await page.locator('.picker-button .unsaved:visible').waitFor();
  await page.evaluate(() => scrollTo(0, 0));
  await page.mouse.move(2, 2);
  const shown = await button.locator('.name').evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1);
  await take('build-long-name', { locked: screen.locked, extra: shown ? [] : [{ rule: 'squeezed-name', what: 'the open build in the build bar', detail: 'not all of its name shows' }] });
  await button.click();
  for (const [view, name] of [['Build names only', 'build-list-names'], ['Build bag pictures', 'build-list-pictures']] as const) {
    await list.getByRole('radio', { name: view }).click();
    // The bags of the builds that aren't open are read when the list opens.
    await page.waitForFunction(() => ![...document.querySelectorAll('.picker-preview')].some((e) => e.textContent === '…' || e.textContent === '...'));
    await page.waitForTimeout(300);
    const extra: Problem[] = [];
    const b = (await list.boundingBox())!;
    const past = Math.max(-b.x, b.x + b.width - screen.width, b.y + b.height - screen.height);
    if (past > 0) extra.push({ rule: 'off-screen', what: 'the build list', detail: `${Math.round(past)}px past the window` });
    if (phone) {
      const was = await page.evaluate(() => scrollY);
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 400);
      await page.waitForTimeout(150);
      if ((await page.evaluate(() => scrollY)) !== was) extra.push({ rule: 'page-scroll', what: 'the page behind the build list', detail: 'moves when the list is scrolled' });
      await list.locator('.picker-items').evaluate((el) => el.scrollTo(0, 0));
    }
    await take(name, { extra });
  }
  await list.getByRole('radio', { name: 'Build names only' }).click();
  await page.keyboard.press('Escape');
  // A new build has the gear in its bag already.
  await page.locator('.build-picker:visible').getByRole('button', { name: 'New build' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Start without saving' }).click();
  await page.waitForTimeout(200);
  const left = await page.getByRole('button', { name: /^Place all gear/ }).count();
  await take('build-new-gear', { locked: screen.locked, extra: left ? [{ rule: 'page-error', what: 'a new build', detail: 'its gear is not in the bag' }] : [] });
}

/** The windows of the build list: starting over with unsaved changes, naming a build with its game mode, the list itself. */
export async function buildWindows(page: Page, screen: Screen, take: Take) {
  await page.waitForSelector('.bag', { state: 'attached' });
  if (screen.phone) await page.locator('nav.steps button', { hasText: 'Hero' }).click();
  const picker = page.locator('.build-picker:visible').first();
  await picker.locator('.picker-button').click();
  await page.getByRole('listbox', { name: 'Saved builds' }).getByRole('button', { name: /^Rename / }).first().click();
  await page.getByRole('radio', { name: 'Raid' }).click();
  await take('build-rename-mode');
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await goTo(page, 'Raid', 'Build');
  if (screen.phone) await page.locator('nav.steps button', { hasText: 'Hero' }).click();
  await picker.locator('.picker-button').click();
  await page.locator('.picker-heading').first().waitFor();
  await take('build-list-modes');
  await page.keyboard.press('Escape');
  // Something changed, then New build: every choice of that window shows.
  if (screen.phone) await page.locator('nav.steps button', { hasText: 'Items' }).click();
  await page.locator('.bag .item-cell').first().scrollIntoViewIfNeeded();
  await page.locator('.bag .item-cell').first().click();
  await page.keyboard.press('Delete');
  if (screen.phone) await page.locator('nav.steps button', { hasText: 'Hero' }).click();
  await picker.getByRole('button', { name: 'New build' }).click();
  const buttons = page.locator('.dialog-actions button');
  const boxes = await buttons.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) })));
  // One row of equal buttons, or on a phone one column of them (the owner, 2026-12-28: "4 un aligned buttons flopped onto the page").
  const lined = boxes.length > 2 && new Set(boxes.map((b) => b.w)).size === 1 && (new Set(boxes.map((b) => b.y)).size === 1 || new Set(boxes.map((b) => b.x)).size === 1);
  await take('build-new', { extra: lined ? [] : [{ rule: 'uneven', what: 'New build buttons', detail: JSON.stringify(boxes) }] });
  await page.keyboard.press('Escape');
}

/** A finished fight's own tables (Chapters), and on phones the game mode picked on the Opponent step. */
export async function fightResult(page: Page, screen: Screen, take: Take) {
  await page.waitForSelector('.bag', { state: 'attached' });
  await goTo(page, 'Chapters', 'Battle');
  if (screen.phone) {
    await page.locator('nav.steps button', { hasText: 'Opponent' }).click();
    await page.locator('.mode-picks').waitFor();
    await take('mode-picks');
    await page.getByRole('radio', { name: 'Raid' }).click();
    await page.locator('nav.steps button', { hasText: 'Fight' }).click();
  } else await goTo(page, 'Raid', 'Battle');
  await page.getByRole('button', { name: /^Run (battle|[\d,]+ battles)$/ }).first().click();
  const table = page.locator('.x-scroll:visible').first();
  await table.waitFor({ timeout: 60000 });
  await table.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await take('fight-result');
}

/** The battle animations (owner, 2026-12-31): the switch, a fight against a build stopped at a few moments, then a raid. */
export async function animations(page: Page, screen: Screen, take: Take) {
  const phone = screen.phone;
  await page.waitForSelector('.bag', { state: 'attached' });
  const step = async (name: string) => phone && page.locator('nav.steps button', { hasText: name }).click();
  const replay = page.locator('.replay:visible');
  const run = page.getByRole('button', { name: /^Run (battle|[\d,]+ battles)$/ }).first();
  const at = async (part: number) => {
    const bar = page.getByRole('slider', { name: 'Time in the battle' });
    await bar.scrollIntoViewIfNeeded();
    const b = (await bar.boundingBox())!;
    await page.mouse.click(b.x + b.width * part, b.y + b.height / 2);
    await replay.evaluate((el, block) => el.scrollIntoView({ block }), phone ? ('start' as const) : ('nearest' as const));
    await page.waitForTimeout(100);
  };
  await goTo(page, 'Arena', 'Battle');
  await step('Opponent');
  await page.locator('select[aria-label="Opponent build"]:visible').selectOption('b:example');
  await step('Fight');
  const toggle = page.getByRole('switch', { name: 'Battle animations' });
  await toggle.scrollIntoViewIfNeeded();
  await take('animations-off');
  await toggle.click();
  await run.click();
  await replay.waitFor({ timeout: 60000 });
  const extra: Problem[] = [];
  await page.waitForTimeout(1200);
  const clock = () => page.locator('.rp-time').innerText();
  const before = await clock();
  await page.waitForTimeout(300);
  if ((await clock()) === before) extra.push({ rule: 'page-error', what: 'the battle animation', detail: 'does not play by itself' });
  // Paused before its picture: a short battle was over by the time a busy computer had taken it, and there was no Pause left (2027-01-02).
  await page.getByRole('button', { name: 'Pause' }).click();
  await take('animations-playing', { extra: extra.splice(0) });
  const height = (await replay.boundingBox())!.height;
  await at(0.2);
  await page.getByRole('button', { name: 'Next moment' }).click();
  await take('animations-step');
  for (const part of [0.3, 0.7, 0.995]) {
    await at(part);
    const now = (await replay.boundingBox())!;
    // Nothing jumps while it plays, and on a computer it all shows at once.
    if (!phone && now.height > screen.height) extra.push({ rule: 'off-screen', what: 'the battle animation', detail: `${Math.round(now.height)}px tall` });
    if (Math.abs(now.height - height) > 30) extra.push({ rule: 'bag-moves', what: 'the battle animation', detail: `its height changed by ${Math.round(now.height - height)}px` });
    await take(`animations-${Math.round(part * 100)}`, { extra: extra.splice(0) });
  }
  // An item's numbers over its fighter: nothing else moves (tester, 2027-01-01).
  await at(0.3);
  for (const side of ['player', 'enemy'] as const) {
    const was = (await replay.boundingBox())!.height;
    await page.locator(`.rp-side[data-side="${side}"] .rp-item > .rp-tile`).first().click();
    await page.locator('.rp-card').waitFor();
    if (Math.abs((await replay.boundingBox())!.height - was) > 1) extra.push({ rule: 'bag-moves', what: 'an item in the animation', detail: 'the animation changed its height when it was clicked' });
    await take(`animations-item-${side}`, { extra: extra.splice(0) });
  }
  await page.locator('.rp-card').getByRole('button', { name: 'Close' }).click();
  // The four running columns, on a phone further down.
  await at(0.4);
  await page.locator('.rp-timeline').evaluate((el) => el.scrollIntoView({ block: innerWidth < 500 ? 'center' : 'nearest' }));
  await take('animations-columns');
  await goTo(page, 'Raid', 'Battle');
  await step('Fight');
  await run.click();
  await page.waitForTimeout(600);
  await at(0.5);
  await take('animations-raid');
}

/** A puzzle's fights play like in the game too, in their window (Discord suggestion, 2027-01-02). */
async function watchInWindow(page: Page, take: Take, name: string) {
  const toggle = page.getByRole('dialog').getByRole('switch', { name: 'Battle animations' });
  await toggle.click();
  const replay = page.getByRole('dialog').locator('.replay');
  await replay.waitFor();
  await page.getByRole('button', { name: 'Pause' }).click();
  for (let i = 0; i < 12; i++) await page.getByRole('button', { name: 'Next moment' }).click();
  await replay.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await take(name);
  await page.locator('.rp-timeline').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await take(`${name}-columns`);
  await toggle.click();
}

/** The border between the bag and the items dragged both ways. */
export async function columnBorder(page: Page, screen: Screen, take: Take) {
  if (screen.phone) return;
  await page.waitForSelector('.bag .item-cell');
  await turnSidebar(page, 'Hide sidebar');
  const border = page.locator('.column-drag');
  if (!(await border.isVisible())) return;
  for (const [name, by] of [['wide-bag', 2000], ['wide-items', -2000]] as const) {
    const b = (await border.boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(Math.max(5, Math.min(screen.width - 5, x + by)), y, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    await take(`border-${name}`, { locked: screen.locked });
  }
  await border.dblclick();
}

/**
 * A finger on one item, then on another: only the last one is marked and shows its dots, after a tap, a press and a turn (owner's
 * phone picture, 2026-12-30: the hat kept its blue edge and its dots while the glove was the selected one).
 */
async function touched(page: Page, bag: string): Promise<Problem[]> {
  const cdp = await page.context().newCDPSession(page);
  const cells = page.locator(`${bag} .item-cell`);
  const ids = [...new Set(await cells.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.item!)))].slice(0, 3);
  const out: Problem[] = [];
  const press = async (id: string, move = 0) => {
    const at = page.locator(`${bag} .item-cell[data-item="${id}"]`).first();
    await at.scrollIntoViewIfNeeded();
    const b = (await at.boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (const d of move ? [move, move / 2, 0] : []) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + d, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(80);
    const of = (cls: string) => cells.evaluateAll((els, c) => [...new Set(els.filter((e) => e.classList.contains(c)).map((e) => (e as HTMLElement).dataset.item))].join(), cls);
    const [selected, hovered] = [await of('selected'), await of('hovered')];
    // A finger never hovers: an item marked that way stays marked when the next one is touched.
    if (selected !== id || hovered) out.push({ rule: 'touch', what: `${move ? 'dragging' : 'tapping'} an item`, detail: `selected: ${selected || 'nothing'}, hovered: ${hovered || 'nothing'}, touched: ${id}` });
  };
  // A tap on each, a second tap on the last (that turns it), and one picked up and put back.
  for (const id of [...ids, ids.at(-1)!]) await press(id);
  await press(ids[0]!, 60);
  await cdp.detach();
  return out;
}

/** The Build page's bag under a finger. (The arena puzzle's is in its own flow.) */
export async function touchBuild(page: Page, screen: Screen, take: Take) {
  if (!screen.phone) return;
  await page.locator('nav.steps button', { hasText: 'Items' }).click();
  await page.locator('.bag .item-cell:visible').first().waitFor();
  await take('build-touch', { extra: await touched(page, '.build-bag') });
}

/** The Puzzle page: a fresh puzzle, an item picked in the storage and dragged into the bag, and the opponent's build. */
export async function puzzle(page: Page, screen: Screen, take: Take) {
  await page.waitForSelector('.bag', { state: 'attached' });
  await page.evaluate(() => (location.hash = '#puzzle=r-2'));
  await page.reload();
  await page.locator('.puzzle-bag .stored-item').first().waitFor();
  const score = page.getByLabel('My score');
  const scored = async () => {
    await page.getByRole('button', { name: 'Check', exact: true }).click();
    await page.waitForFunction(() => /^[\d.]+$/.test(document.querySelector('.puzzle-score')?.textContent?.trim() ?? ''), undefined, { timeout: 90000 });
  };
  // The storage lines up with the bag: their tops beside each other, or their left edges below each other.
  const first = await page.evaluate(() => {
    const at = (q: string) => document.querySelector(q)!.getBoundingClientRect();
    const [slot, store] = [at('.puzzle-bag .bag'), at('.puzzle-bag .storage')];
    const border = slot.width / 10; // the bag's empty cells round its 8 columns
    return Math.min(Math.abs(slot.top + border - store.top), Math.abs(slot.left + border - store.left));
  });
  await take('puzzle', { locked: screen.width >= 1100, extra: first > 4 ? [{ rule: 'puzzle', what: 'the storage beside the bag', detail: `${Math.round(first)}px out of line` }] : [] });
  const bag = await box(page, '.puzzle-bag .bag');
  await page.locator('.puzzle-bag .stored-item').first().click();
  const after = await box(page, '.puzzle-bag .bag');
  const moved = Math.max(Math.abs(after.x - bag.x), screen.phone ? 0 : Math.abs(after.y - bag.y));
  await take('puzzle-item', { locked: screen.width >= 1100, extra: moved > 1 ? [{ rule: 'bag-moves', what: 'selecting an item', detail: `the bag moved ${Math.round(moved)}px` }] : [] });
  // Dragged from the storage into the bag.
  const item = await box(page, '.puzzle-bag .stored-item');
  const cells = await box(page, '.puzzle-bag .bag');
  await page.mouse.move(item.x + 10, item.y + 10);
  await page.mouse.down();
  await page.mouse.move(cells.x + cells.width / 2, cells.y + cells.height / 2, { steps: 8 });
  await take('puzzle-dragging');
  await page.mouse.up();
  const placed = await page.locator('.puzzle-bag .item-cell').count();
  // One item is enough for a breakdown, and putting it down doesn't open its details over that.
  await page.mouse.move(cells.x + cells.width / 2 + 3, cells.y + cells.height / 2 + 3);
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await page.locator('.puzzle-work li').first().waitFor({ timeout: 30000 }).catch(() => {});
  const told = await page.locator('.puzzle-work li').count();
  await take('puzzle-one-placed', { locked: screen.width >= 1100, extra: [...(placed ? [] : [{ rule: 'puzzle' as const, what: 'dragging from the storage', detail: 'nothing landed in the bag' }]), ...(told ? [] : [{ rule: 'puzzle' as const, what: 'the breakdown', detail: "isn't there after an item was put down" }])] });
  const searching = Date.now();
  await page.waitForFunction(() => /^100/.test(document.querySelector('.puzzle-rows b')?.textContent ?? ''), undefined, { timeout: 170000 });
  console.log(`${screen.name}: Optimize took ${Math.round((Date.now() - searching) / 1000)} s more`);
  // The results show with ten items still missing (owner, 2026-12-30).
  await page.waitForFunction(() => /^[\d.]+$/.test(document.querySelector('.puzzle-score')?.textContent?.trim() ?? ''));
  await take('puzzle-part', { locked: screen.width >= 1100, extra: (await page.locator('.puzzle-left').count()) ? [] : [{ rule: 'puzzle', what: 'how many items are left', detail: "isn't shown" }] });
  await page.getByRole('button', { name: /^Optimize/ }).last().click();
  await scored();
  await take('puzzle-optimized', { extra: (await score.textContent())!.startsWith('100') ? [] : [{ rule: 'puzzle', what: "Optimize's arrangement", detail: "isn't scored as 100" }] });
  await page.waitForFunction(() => !document.querySelector('.puzzle-breakdown.old'));
  await page.locator('.puzzle-work li').first().hover();
  const lines = await page.locator('.puzzle-work li').count();
  const items = await page.locator('.puzzle-work li .bd-icon').count();
  await take('puzzle-breakdown', { locked: screen.width >= 1100, extra: lines >= items && items > 5 ? [] : [{ rule: 'puzzle', what: 'the breakdown', detail: `${items} items in it` }] });
  await page.getByRole('button', { name: 'Details' }).click();
  await take('puzzle-fight');
  await watchInWindow(page, take, 'puzzle-watched');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  // A strong build with a pet and an artifact.
  await page.evaluate(() => (location.hash = '#puzzle=r-241'));
  await page.reload();
  await page.locator('.puzzle-brought img').nth(1).waitFor();
  await take('puzzle-pet', { locked: screen.width >= 1100 });
  await page.getByRole('button', { name: "Today's" }).or(page.getByRole('tab', { name: "Today's" })).click();
  await page.locator('.puzzle-bag .stored-item').first().waitFor();
  await take('puzzle-today');
  // The opponent's build, before any fight and with the fights against it beside it.
  await page.evaluate(() => (location.hash = '#puzzle=r-2'));
  await page.reload();
  const foe = page.locator('button.puzzle-foe');
  await foe.click();
  await take('puzzle-opponent');
}

/** The arena puzzles and the best builds: every popout of the build, the item's details, a target's build, the Random league. */
export async function arenaPuzzles(page: Page, screen: Screen, take: Take) {
  await page.waitForSelector('.bag', { state: 'attached' });
  const locked = screen.width >= 1100;
  await page.route(LADDER_URL, (r) => r.fulfill({ status: 404, body: '' }));
  await page.evaluate(() => (location.hash = '#puzzle=arena-diamond-2026-12-31'));
  await page.reload();
  const scored = async () => {
    await page.getByRole('button', { name: 'Check', exact: true }).click();
    await page.waitForFunction(() => /^[\d.]+$/.test(document.querySelector('.puzzle-score')?.textContent?.trim() ?? ''), undefined, { timeout: 90000 });
  };
  await take('arena-unchecked', { locked });
  await scored();
  // Where it is on the page: tapping an item further down scrolls a phone.
  const place = async () => ({ ...(await box(page, '.arena-room .bag')), scrolled: await page.evaluate(() => window.scrollY) });
  const bag = await place();
  const same = async (what: string): Promise<Problem[]> => {
    const now = await place();
    const moved = Math.max(Math.abs(now.x - bag.x), Math.abs(now.y + now.scrolled - bag.y - bag.scrolled), Math.abs(now.width - bag.width));
    return moved > 1 ? [{ rule: 'bag-moves', what, detail: `the bag moved ${Math.round(moved)}px` }] : [];
  };
  // The owner, twice: "massive ahh bag and tiny ahh shop". The shop's box is the wider one, its pictures at least as big as the bag's squares.
  const [room, shop, tile] = [await box(page, '.arena-room'), await box(page, '.arena-shop'), await box(page, '.arena-shop .list-row')];
  const square = (await box(page, '.arena-room .bag .cell')).width;
  const tiny = !screen.phone && (shop.width < room.width || tile.width < square);
  await take('arena', { locked, extra: tiny ? [{ rule: 'puzzle', what: 'the shop beside the bag', detail: `shop ${Math.round(shop.width)} wide, bag box ${Math.round(room.width)}; pictures ${Math.round(tile.width)}, bag squares ${Math.round(square)}` }] : [] });
  // A search and its end: the pictures come back as big as they were.
  const search = page.locator('.arena-shop').getByPlaceholder(/^Search/);
  await search.fill('sword');
  await page.waitForTimeout(100);
  await search.fill('');
  await take('arena-searched', { locked });
  for (const [name, label] of [['hero', 'Hero slot'], ['gear', 'Gear slots'], ['pets', 'Pet slots'], ['links', 'Link slots'], ['skins', 'Skin slots'], ['blessings', 'Blessings']] as const) {
    await page.getByRole('list', { name: label }).getByRole('listitem').first().click();
    await page.locator('.slot-popout').first().waitFor();
    await take(`arena-${name}`, { extra: await same(`opening ${name}`) });
    await page.keyboard.press('Escape');
    await page.locator('.slot-popout').first().waitFor({ state: 'detached' });
  }
  await page.locator('.arena-room .item-cell').first().click();
  await take('arena-item', { locked, extra: await same('selecting an item') });
  // Into the storage and back out of the way: the bag stays where it is.
  if (!screen.phone) {
    const from = await box(page, '.arena-room .item-cell');
    const store = await box(page, '.arena-room .storage');
    await page.mouse.move(from.x + 5, from.y + 5);
    await page.mouse.down();
    await page.mouse.move(store.x + store.width / 2, store.y + store.height / 2, { steps: 8 });
    await page.mouse.up();
    await take('arena-stored', { locked, extra: [...(await same('putting an item in the storage')), ...((await page.locator('.arena-room .stored-item').count()) ? [] : [{ rule: 'puzzle' as const, what: 'dragging into the storage', detail: 'nothing landed there' }])] });
    await page.getByRole('button', { name: 'Undo' }).click();
  }
  if (screen.phone) await take('arena-touch', { extra: await touched(page, '.arena-room') });
  // One item out: there's room again, and the score is worked out anew.
  await page.getByRole('button', { name: 'Remove' }).click();
  await take('arena-changed', { locked, extra: await same('taking an item out') });
  // Dragged off the bag onto the page's first box: out too.
  const items = () => page.evaluate(() => new Set([...document.querySelectorAll('.arena-room .item-cell')].map((e) => e.getAttribute('title') ?? e.className)).size + document.querySelectorAll('.arena-room .item-cell').length);
  const had = await items();
  // On a phone both have to be in the window: the bag low in it, the first box right above.
  await page.evaluate((phone) => window.scrollTo(0, phone ? scrollY + document.querySelector('.arena-room .item-cell')!.getBoundingClientRect().top - innerHeight * 0.8 : 200), screen.phone);
  const held = await box(page, '.arena-room .item-cell');
  const off = await box(page, '.puzzle-side .panel');
  await page.mouse.move(held.x + 5, held.y + 5);
  await page.mouse.down();
  await page.mouse.move(off.x + 40, off.y + off.height - 20, { steps: 8 });
  await take('arena-drag-off');
  await page.mouse.up();
  await page.waitForTimeout(100);
  if ((await items()) >= had) await take('arena-dragged-off', { extra: [{ rule: 'puzzle', what: 'dragging an item off the bag', detail: 'it is still in the bag' }] });
  await page.evaluate(() => window.scrollTo(0, 0));
  // How achievable the build is, in its own box (Discord suggestion, 2027-01-02).
  await page.locator('.real-button:enabled').click();
  await page.locator('.achievable .route').waitFor();
  await take('arena-achievable');
  await page.locator('.achievable').getByRole('button', { name: 'Close' }).click();
  await page.locator('.arena-tools').getByRole('button', { name: 'Export' }).click();
  await take('arena-export');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await page.locator('.arena-tools').getByRole('button', { name: 'Import' }).click();
  await take('arena-import');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await scored();
  await page.locator('button.puzzle-foe').click();
  await page.locator('.battle-chip').first().waitFor();
  await take('arena-target');
  await page.locator('.battle-chip').last().click();
  await take('arena-battle', { extra: (await page.locator('.bd-head').count()) ? [] : [{ rule: 'puzzle', what: "a battle's breakdown", detail: "isn't there" }] });
  await watchInWindow(page, take, 'arena-watched');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.getByRole('tab', { name: 'Random', exact: true }).click();
  await scored();
  await take('arena-random', { locked });
  // The owner's Raven build: its pets' items are shadows in the bag, and Poison Coating's slots are there to mark.
  await page.evaluate(() => (location.hash = '#puzzle=OGL1.master.0dn-05e03j-0bw0bw-07u07u-05e03j0bw07u-0bd0ii096-0cq00f-0bw34007u64003j62005e4430bw74007u4400ig14003r02004f20004f30000g00000g40003e501'));
  await page.reload();
  await page.locator('.arena-room .spawn-shadow').first().waitFor();
  const mark = page.locator('.arena-tools button', { hasText: 'Poison Coating' });
  await mark.click();
  const slots = await box(page, '.arena-room .bag');
  for (const [x, y] of [[0.25, 0.3], [0.35, 0.3]] as const) await page.locator('.arena-room .bag').click({ position: { x: slots.width * x, y: slots.height * y } });
  await take('arena-slots', { locked, extra: /2\/2/.test((await mark.textContent()) ?? '') ? [] : [{ rule: 'puzzle', what: "marking the skill's slots", detail: (await mark.textContent()) ?? '' }] });
  await mark.click();
  await page.getByRole('tab', { name: 'Best builds' }).click();
  await page.locator('.best-league').nth(2).waitFor();
  await take('best-builds', { locked });
  await page.getByRole('list', { name: 'Platinum builds' }).getByRole('listitem').last().click();
  await take('best-builds-other', { locked });
  await page.getByRole('button', { name: 'Try it' }).first().click();
  await scored();
  await take('arena-tried', { locked });
  // A day drawn from the build ladder, and one that can't be loaded.
  const { data } = loadGameDataFromDir(join(fileURLToPath(new URL('.', import.meta.url)), '../../data'));
  await page.clock.setFixedTime(new Date('2027-01-05T12:00:00Z'));
  await page.unroute(LADDER_URL);
  await page.route(LADDER_URL, (r) => r.abort());
  await page.evaluate(() => (location.hash = '#puzzle=arena-diamond-2027-01-05'));
  await page.reload();
  await page.getByRole('button', { name: 'Try again' }).waitFor();
  await take('arena-not-loaded', { locked });
  await page.unroute(LADDER_URL);
  await page.route(LADDER_URL, (r) => r.fulfill({ status: 200, body: JSON.stringify(sampleLadder(data, undefined, '2027-01-05')), contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } }));
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.locator('.arena-room .bag').waitFor();
  await take('arena-drawn', { locked });
}

/** The Puzzle page's build ladder with made-up results, open; `answer` is what the bot's server sends. */
async function openLadder(page: Page) {
  const answer = { status: 200, body: JSON.stringify(sampleLadder(loadGameDataFromDir(join(fileURLToPath(new URL('.', import.meta.url)), '../../data')).data)) };
  await page.route(LADDER_URL, (r) => r.fulfill({ ...answer, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } }));
  await page.waitForSelector('.bag', { state: 'attached' });
  const again = async () => {
    await page.evaluate(() => (location.hash = '#puzzle=ladder'));
    await page.reload();
  };
  await again();
  const cards = page.locator('.ladder-card');
  await cards.nth(5).waitFor();
  return { answer, again, cards };
}

/** The build ladder on the Puzzle page: its cards, one picked, its search and entering a build. */
export async function buildLadder(page: Page, screen: Screen, take: Take) {
  const locked = screen.width >= 1100;
  const { answer, cards } = await openLadder(page);
  await page.getByText('Calculating…').waitFor();
  // The owner, 2026-12-31: "I need the +4 to be visible on the page along with the same for all other builds".
  const levels = await page.locator('.ladder-card .pic-plus').evaluateAll((els) => els.filter((e) => e.getClientRects().length && /^\+\d$/.test(e.textContent!)).length);
  // The owner, 2027-01-01: "Skill link, pet, and skin stars are all missing", "You also hide some of the blessings when theres too many".
  const hidden = await page.locator('.ladder-card').evaluateAll((els) => {
    const seen = (e: Element | null) => !!e?.getClientRects().length;
    const starless = els.flatMap((c) => [...c.querySelectorAll('.ladder-pics .best-row:not(:first-child) .slot-tile')]).filter((t) => !seen(t.querySelector('.pic-stars')) || !/^★\d$/.test(t.querySelector('.pic-stars')!.textContent!)).length;
    const cut = els.flatMap((c) => [...c.querySelectorAll('.best-blessings')]).filter((b) => b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1).length;
    return { starless, cut };
  });
  await take('ladder', {
    locked,
    extra: [
      ...(levels === (await cards.count()) ? [] : [{ rule: 'puzzle', what: "the weapons' +x", detail: `shows on ${levels} of ${await cards.count()} cards` } as const]),
      ...(hidden.starless ? [{ rule: 'puzzle', what: 'stars of pets, skins and links', detail: `missing on ${hidden.starless} pictures` } as const] : []),
      ...(hidden.cut ? [{ rule: 'puzzle', what: 'blessings', detail: `cut off on ${hidden.cut} cards` } as const] : []),
    ],
  });
  // A click anywhere on a card opens the build: every matchup, its exact stats, gear and the rest. One of them opens from there.
  await cards.nth(1).locator('.bag-preview').click();
  const look = page.locator('.ladder-look');
  await take('ladder-build', { locked, extra: (await look.locator('.ladder-foes button').count()) === (await cards.count()) - 1 ? [] : [{ rule: 'puzzle', what: 'the matchups', detail: "aren't all in the build's window" }] });
  // Its pictures have no names: each one tapped says its name on a line that's always there, so nothing moves.
  const pics = look.locator('.best-pics button');
  const tall = () => look.locator('.arena-look-in').evaluate((el) => el.getBoundingClientRect().height);
  const before = await tall();
  const grown: string[] = [];
  for (const pic of await pics.all()) {
    await pic.click();
    if (Math.abs((await tall()) - before) > 1) grown.push((await pic.getAttribute('title'))!);
  }
  await take('ladder-build-name', { locked, extra: grown.length ? [{ rule: 'bag-moves', what: "the build's window", detail: `its height changes with the name of ${grown.join(', ')}` }] : [] });
  await look.locator('table').last().scrollIntoViewIfNeeded();
  await take('ladder-build-stats', { locked });
  await look.locator('.ladder-foes button').first().click();
  await page.mouse.move(2, 2);
  await take('ladder-build-foe', { locked });
  await page.keyboard.press('Escape');
  await cards.last().scrollIntoViewIfNeeded();
  await take('ladder-end', { locked });
  // Its search: my Mythics, a filter, another order, and nothing left.
  const tools = page.locator('.ladder-tools');
  await tools.getByRole('button', { name: 'My Mythics' }).click();
  for (const g of await tools.locator('.ladder-gear').all()) await g.locator('.gear-pic').first().click();
  await tools.getByRole('radio', { name: '2', exact: true }).click();
  await take('ladder-mine', { locked });
  await page.keyboard.press('Escape');
  await tools.getByRole('button', { name: 'Show all' }).click();
  await tools.getByRole('button', { name: 'Filters' }).click();
  await page.getByLabel('Coins: at most').fill('150');
  await page.getByLabel('Mythic pieces: at most').fill('2');
  await take('ladder-filters', { locked });
  // The owner, 2027-01-02: everything a build beats.
  await page.locator('.ladder-loses .ps-button').click();
  await take('ladder-loses-list', { locked });
  await page.locator('.ladder-loses').getByRole('option').nth(2).click();
  await take('ladder-loses', { locked });
  await page.keyboard.press('Escape');
  await tools.locator('.ps-button').click();
  await take('ladder-sort', { locked });
  await page.getByRole('option', { name: 'Worst matchup' }).click();
  await page.mouse.move(2, 2);
  const top = await page.locator('.ladder-cards').evaluate((el) => el.scrollTop);
  await take('ladder-sorted', { locked, extra: top ? [{ rule: 'puzzle', what: 'the build ladder', detail: `starts ${top}px down after another search` }] : [] });
  await page.getByLabel("Search builds by what's in them").fill('nothing like this');
  await take('ladder-none', { locked });
  await tools.getByRole('button', { name: 'Show all' }).click();
  await tools.getByRole('button', { name: 'Enter a build' }).click();
  await page.getByLabel('Paste a build code').fill(JSON.parse(answer.body).builds[0].code);
  await page.getByRole('slider', { name: 'HP' }).fill('80');
  await page.mouse.move(2, 2);
  await take('ladder-enter', { locked });
  // One that costs more than any run brings in: refused.
  await page.getByLabel('Paste a build code').fill(TOO_DEAR);
  await page.locator('.ladder-entry .field-error').waitFor();
  await take('ladder-refused', { locked });
}

/** The rest of the build ladder: a build exported, one opened from it, every fight done, and no results. A part of its own: measuring all its cards takes long. */
export async function ladderResults(page: Page, screen: Screen, take: Take) {
  const locked = screen.width >= 1100;
  const { answer, again, cards } = await openLadder(page);
  await page.getByRole('button', { name: 'Export', exact: true }).first().click();
  await take('ladder-export', { locked });
  await page.keyboard.press('Escape');
  await cards.getByRole('button', { name: 'Try it' }).first().click();
  await page.locator('.arena-room .bag').waitFor();
  await take('ladder-tried', { locked });
  // Every fight is done: nothing says it's calculating.
  answer.body = JSON.stringify({ ...JSON.parse(answer.body), waiting: 0, left: 0, again: undefined, minutes: undefined });
  await again();
  await cards.nth(5).waitFor();
  await take('ladder-done', { locked, extra: (await page.locator('.ladder-busy').count()) ? [{ rule: 'puzzle', what: 'the build ladder', detail: "says it's calculating when every fight is done" }] : [] });
  Object.assign(answer, { status: 404, body: '' });
  await again();
  await page.getByText('No builds yet.').waitFor();
  await take('ladder-empty', { locked });
}

/** Someone who has never been here: the welcome box is open and the account is empty. */
export async function firstVisit(page: Page, screen: Screen, take: Take) {
  await page.waitForSelector('.bag', { state: 'attached' });
  await take('first-visit', { locked: screen.locked });
  // The settings one by one, every step (Discord suggestion, 2027-01-01).
  await page.getByRole('button', { name: 'Choose my settings' }).click();
  const choices = page.getByRole('dialog', { name: 'Tour of the settings' });
  const heights = new Set<number>();
  for (let i = 1; ; i++) {
    await page.waitForTimeout(1300);
    heights.add(Math.round((await choices.boundingBox())!.height));
    await take(`settings-tour-${i}`, heights.size > 1 ? { extra: [{ rule: 'bag-moves', what: 'the tour of the settings', detail: `its height changes: ${[...heights].join(', ')}px` }] } : {});
    const next = choices.getByRole('button', { name: 'Next' });
    if (!(await next.count())) break;
    await next.click();
  }
  await choices.getByRole('button', { name: 'Done' }).click();
  // The tour's step about the settings, and the settings opened from it.
  await page.getByRole('button', { name: 'Take the tour' }).click();
  await page.getByRole('button', { name: 'Start the tour' }).click();
  const tour = page.getByRole('dialog', { name: 'Tutorial' });
  while (!(await tour.getByRole('heading', { name: 'Make it yours' }).count())) await tour.getByRole('button', { name: 'Next' }).click();
  await take('tour-settings');
  await page.locator('[data-tour="topbar.settings"]').click();
  await take('tour-settings-open');
  // The hero picker while no heroes are saved.
  await page.keyboard.press('Escape');
  await tour.getByRole('button', { name: 'Skip tour' }).click();
  if (screen.phone) await page.locator('nav.steps button', { hasText: 'Hero' }).click();
  await page.locator('.setup-hero .hero-pick .slot-tile').first().click();
  await take('no-heroes', { locked: screen.locked });
}

/** The Gear box as a list, the way new players get it. (Phones always have the list: the tour has it.) */
export async function gearList(page: Page, screen: Screen, take: Take) {
  await page.waitForSelector('.bag .item-cell', { state: 'attached' });
  if (screen.phone) await page.locator('nav.steps button', { hasText: 'Gear' }).click();
  await take('build-gear-list', { locked: screen.locked, extra: screen.locked ? await fillsWindow(page) : [] });
  // Opening a list leaves the box where it is: it scrolled away from under the pointer, and the list closed by itself (2027-01-02).
  const list = page.locator('.build-gear');
  if (screen.locked && (await list.evaluate((el) => (el.scrollTop = 20))) && (await list.evaluate((el) => el.scrollTop)) === 20) {
    const at = (await page.locator('.setup-gear .ps-button').first().boundingBox())!;
    await page.mouse.click(at.x + 30, at.y + 8);
    await page.getByRole('option', { name: 'Meteor Hammer' }).first().waitFor();
    const after = await list.evaluate((el) => el.scrollTop);
    await take('build-gear-list-open', { extra: after === 20 ? [] : [{ rule: 'jumps', what: 'the Gear box when its list opens', detail: `scrolled from 20 to ${after}px` }] });
    await page.keyboard.press('Escape');
    await list.evaluate((el) => (el.scrollTop = 0));
  }
  // An artifact that's owned says what it gives (Discord suggestion, 2027-01-02: the words left the box on a phone).
  const gear = page.locator('.setup-gear');
  for (const weapon of ['Meteor Hammer', 'Deathrattle', 'Staff of Vitality']) {
    await gear.locator('.ps-button').first().click();
    // Straight on the option: on a short window the mouse's way there scrolls the list under it, which closes the picker.
    await page.getByRole('option', { name: weapon }).first().dispatchEvent('click');
    await gear.locator('.artifact-pick select').first().selectOption('0');
    // On a short window the list scrolls: from its top, as a player finds it.
    if (screen.locked) await page.locator('.build-gear').evaluate((el) => (el.scrollTop = 0));
    await take(`gear-list-artifact-${weapon.split(' ')[0]!.toLowerCase().replace(/\W/g, '')}`, { locked: screen.locked });
  }
}

/** A 1920 × 935 window at other browser zoom levels (tester, 2026-12-25): balanced zoomed out, never the phone page zoomed in. */
export async function zoomed(page: Page, screen: Screen, take: Take) {
  if (screen.name !== 'wide') return;
  await page.waitForSelector('.bag .item-cell');
  for (const zoom of [50, 67, 150, 175, 200, 250, 300]) {
    await page.setViewportSize({ width: Math.round(192000 / zoom), height: Math.round(93500 / zoom) });
    await settle(page);
    const locked = zoom < 100;
    const extra: Problem[] = locked ? await fillsWindow(page) : [];
    if (await page.locator('.phone-bar').count()) extra.push({ rule: 'phone-on-computer', what: `zoom ${zoom}%`, detail: 'the phone steps are showing' });
    await take(`zoom-${zoom}`, { locked, extra });
  }
  // The strip's ☰ opens the whole sidebar over the page.
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  await take('zoom-300-menu');
}

/**
 * Measures what's on screen, then everything further down: the page and each list is scrolled through, because a player does too.
 * All of it is put back afterwards.
 */
export async function look(page: Page, locked: boolean): Promise<Problem[]> {
  await settle(page);
  const found = [...(await page.evaluate(measure, { locked })), ...(await page.evaluate(measureText))];
  const stops = await page.evaluate(() => {
    const open = [...document.querySelectorAll('[role=dialog], .slot-popout, .menu, [role=listbox]')].filter((e) => (e as HTMLElement).checkVisibility());
    const all = [document.scrollingElement!, ...document.querySelectorAll('body *')] as HTMLElement[];
    const rolls = all.filter((el) => {
      if (el === document.scrollingElement) return !open.length && el.scrollHeight > innerHeight + 20;
      if (el.scrollHeight <= el.clientHeight + 20 || el.clientHeight < 60 || !/auto|scroll/.test(getComputedStyle(el).overflowY)) return false;
      return el.checkVisibility() && (!open.length || open.some((o) => o.contains(el) || el.contains(o)));
    });
    return rolls.map((el, i) => {
      el.dataset.uiCheckRoll = String(i);
      // A long list has the same rows all the way: its start and end are enough.
      return Math.min(6, Math.ceil(el.scrollHeight / (el === document.scrollingElement ? innerHeight - 140 : el.clientHeight)));
    });
  });
  for (const [i, n] of stops.entries()) {
    const mark = `[data-ui-check-roll="${i}"]`;
    // null: the page drew that list again meanwhile, so there's nothing left to scroll.
    const was = await page.evaluate((m) => document.querySelector(m)?.scrollTop ?? null, mark);
    if (was === null) continue;
    for (let k = 0; k < n; k++) {
      await page.evaluate(([m, part]) => {
        const e = document.querySelector(m);
        e?.scrollTo({ top: part * (e.scrollHeight - (e === document.scrollingElement ? innerHeight : e.clientHeight)), behavior: 'instant' });
      }, [mark, n > 1 ? k / (n - 1) : 0] as const);
      await page.waitForTimeout(30);
      found.push(...(await page.evaluate(measureText)));
    }
    await page.evaluate(([m, top]) => {
      const e = document.querySelector<HTMLElement>(m);
      e?.scrollTo({ top, behavior: 'instant' });
      delete e?.dataset.uiCheckRoll;
    }, [mark, was] as const);
  }
  const once = new Map(found.map((p) => [`${p.rule}: ${p.what}`, p]));
  return [...once.values()];
}

/** What can be tried out and hidden: costs, typed-over stats, the switches and the stats on the Battle page, messages (28 Dec suggestions). */
export async function tryOuts(page: Page, screen: Screen, take: Take) {
  const build = { locked: screen.locked };
  const phone = screen.phone;
  await page.waitForSelector('.bag', { state: 'attached' });
  const step = async (label: string) => phone && (await page.locator('nav.steps button', { hasText: label }).click());
  await step('Items & bag');
  await page.locator('.bag .item-cell').first().waitFor();
  await page.getByRole('switch', { name: 'Show costs' }).click();
  const list = page.locator('.items-box .list');
  await list.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
  // A cost never lies over its item's picture (owner, 2026-12-28).
  const covered = await page.locator('.items-box .list.compact .list-row').evaluateAll((rows) =>
    rows.filter((r) => {
      const [a, b] = ['.icon img', '.cost'].map((s) => r.querySelector(s)?.getBoundingClientRect());
      return a && b && a.right > b.left + 1 && a.bottom > b.top + 1;
    }).map((r) => (r as HTMLElement).innerText),
  );
  await take('build-costs', { ...build, extra: [...(await itemsFit(page)), ...(covered.length ? [{ rule: 'covered' as const, what: 'item cost', detail: `over the picture of ${covered.length} items` }] : [])] });
  if (phone) {
    // Tapping an item in the shop puts it in the bag and leaves the list where it is, for the next tap (Discord, 2026-12-29);
    // its details are in the Item box under the list.
    await page.locator('.bag-tools').getByRole('button', { name: 'Clear all' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Clear all' }).click();
    const fourth = list.locator('.list-row').nth(3);
    await fourth.scrollIntoViewIfNeeded();
    const before = (await fourth.boundingBox())!.y;
    await fourth.click();
    await page.waitForTimeout(900);
    const moved = Math.abs((await fourth.boundingBox())!.y - before);
    const details = await page.locator('.item-panel .item-dock').count();
    await take('build-bought', { extra: [
      ...(moved > 2 ? [{ rule: 'page-scroll' as const, what: 'the item list after a tap', detail: `moved ${Math.round(moved)}px` }] : []),
      ...(details ? [] : [{ rule: 'page-error' as const, what: 'details of a bought item', detail: 'not there' }]),
    ] });
  } else {
    await page.locator('.items-box').getByRole('radio', { name: 'List view' }).click();
    await take('build-costs-list', build);
    await page.locator('.items-box').getByRole('radio', { name: 'Compact view' }).click();
    await page.keyboard.press('Control+z');
    await page.locator('.message-toast').waitFor();
    await take('build-message', build);
  }
  await page.getByRole('switch', { name: 'Show costs' }).click();
  await page.getByRole('tab', { name: 'Stats' }).click();
  await page.locator('.test-stat input').first().fill('80');
  await page.locator('.test-stats').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await take('build-stats-tab', build);
  if (phone) return tryScreenshot(page, screen, take);
  await goTo(page, 'Arena', 'Battle');
  await page.locator('select[aria-label="Opponent build"]:visible').selectOption('b:example');
  await page.locator('.foe-setup').waitFor();
  const me = page.getByRole('region', { name: 'You' });
  for (const s of (await me.getByRole('switch').all()).slice(0, 2)) await s.click();
  await me.getByRole('switch').first().scrollIntoViewIfNeeded();
  await take('battle-switches');
  await page.getByRole('button', { name: 'Edit the opponent on the Build page' }).click();
  await take('opponent-build');
  await goTo(page, 'Profile');
  // Max everything is on in this check, so a saved build picked as the opponent is at max stars already (a player's report, 2027-01-02).
  await page.locator('.profile-page .max-foe.on', { hasText: 'Everything is max' }).waitFor();
  await take('opponent-profile-max');
  await goTo(page, 'Arena', 'Build');
  await page.getByRole('button', { name: 'Back to my build' }).first().click();
  await goTo(page, 'Arena', 'Battle');
  await me.getByRole('button', { name: 'Detailed stats' }).click();
  await page.locator('.battle-stats').waitFor();
  const scrolls = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  const bags = await page.locator('.battle-tab .bag').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.top >= 0 && r.bottom <= innerHeight).length);
  await take('battle-detailed-stats', { extra: scrolls > 1 || bags < 2 ? [{ rule: 'page-scroll', what: 'Detailed stats', detail: `${bags} bags in view, the page scrolls ${scrolls}px` }] : [] });
  await goTo(page, 'Raid', 'Battle');
  await take('raid-detailed-stats');
  // Every page starts at the same height (Discord suggestion, 2027-01-02).
  const pageTop = () => page.locator(':is(.main, .profile-page) .panel').evaluateAll((els) => Math.min(...els.map((e) => e.getBoundingClientRect()).filter((r) => r.width > 40 && r.height > 10).map((r) => Math.round(r.top + scrollY))));
  const battleTop = await pageTop();
  await goTo(page, 'Profile');
  await page.locator('.profile-heroes').waitFor();
  const profileTop = await pageTop();
  const long = await page.locator('.profile-page .panel').evaluateAll((els) => els.filter((e) => e.scrollHeight > e.clientHeight + 1).map((e) => `${e.querySelector('h2')?.textContent}: ${e.scrollHeight - e.clientHeight}px`));
  await take('profile-fits', {
    extra: [
      ...(long.length ? [{ rule: 'page-scroll' as const, what: 'Profile', detail: long.join(', ') }] : []),
      ...(profileTop !== battleTop ? [{ rule: 'shifts' as const, what: 'the top of the page', detail: `Profile starts at ${profileTop}px, Battle at ${battleTop}px` }] : []),
    ],
  });
  await goTo(page, 'Arena', 'Build');
  await tryScreenshot(page, screen, take);
}

/** What may not move: every box and everything that can be pressed, outside the item details themselves. */
const STEADY = '.main .panel, .main h2, .main button, .main input, .main select, .main .bag, .main .storage, .puzzle-bag';

/** Remembers where everything is on the page (not in the window: the page may scroll to what's tapped). */
export const markPlaces = (page: Page) =>
  page.evaluate((all) => {
    const places = new Map<Element, { x: number; y: number; w: number; h: number }>();
    for (const el of document.querySelectorAll(all)) {
      if (!(el as HTMLElement).checkVisibility() || el.closest('.item-dock, .item-float, .list, .bag *, .storage *, .message-toast')) continue;
      const r = el.getBoundingClientRect();
      places.set(el, { x: r.x, y: r.y + scrollY, w: r.width, h: r.height });
    }
    Object.assign(window, { uiCheckPlaces: places });
  }, STEADY);

/** What moved or changed size since then. */
export const movedSince = (page: Page, doing: string, phone: boolean): Promise<Problem[]> =>
  page.evaluate(({ what, phone }) => {
    const out: { rule: 'shifts'; what: string; detail: string }[] = [];
    const places = (window as unknown as { uiCheckPlaces: Map<Element, { x: number; y: number; w: number; h: number }> }).uiCheckPlaces;
    let first: Element | null = null;
    for (const [el, was] of places) {
      if (!el.isConnected || !(el as HTMLElement).checkVisibility()) continue;
      const r = el.getBoundingClientRect();
      const [dx, dy] = [r.x - was.x, r.y + scrollY - was.y];
      // On a computer the details have a column end or a layer of their own; on a phone the page ends where they end.
      const grown = el.matches(phone ? '.panel' : '.panel:not(.item-panel)') ? Math.max(Math.abs(r.height - was.h), Math.abs(r.width - was.w)) : 0;
      if (Math.max(Math.abs(dx), Math.abs(dy), grown) <= 1.5) continue;
      // The box that moved says it all; what's in it moved with it.
      if (first?.contains(el)) continue;
      first = el;
      const name = (el.matches('.panel') ? el.querySelector('h2')?.firstChild?.textContent : null) ?? el.getAttribute('aria-label') ?? el.textContent!.trim().slice(0, 30);
      out.push({ rule: 'shifts', what: `${what}: ${el.tagName.toLowerCase()}.${el.classList[0] ?? ''} "${name.replace(/\d+/g, '#').trim()}"`, detail: grown > 1.5 ? `grew from ${Math.round(was.w)}×${Math.round(was.h)} to ${Math.round(r.width)}×${Math.round(r.height)}` : `moved ${Math.round(dx)}px sideways, ${Math.round(dy)}px down` });
      if (out.length >= 4) break;
    }
    return out;
  }, { what: doing, phone });

/** Taps several different items: only the details change, and nothing around them (or the page under the finger) moves. */
async function steady(page: Page, screen: Screen, cells: string, where: string): Promise<Problem[]> {
  const ids = [...new Set(await page.locator(cells).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.item ?? '')))].filter(Boolean);
  const pick = ids.filter((_, i) => i % Math.max(1, Math.floor(ids.length / 7)) === 0).slice(0, 7);
  const out: Problem[] = [];
  for (const id of pick) {
    const cell = page.locator(`${cells}[data-item="${id}"]`).first();
    await cell.scrollIntoViewIfNeeded();
    const scrolled = await page.evaluate(() => scrollY);
    await markPlaces(page);
    // Another item may lie over the middle of an L-shaped one.
    if (!(await cell.click({ timeout: 1500 }).then(() => true, () => false))) continue;
    await page.waitForTimeout(250);
    out.push(...(await movedSince(page, `picking an item (${where})`, screen.phone)));
    const now = await page.evaluate(() => scrollY);
    if (Math.abs(now - scrolled) > 1) out.push({ rule: 'shifts', what: `picking an item (${where}): the page`, detail: `scrolled ${Math.round(now - scrolled)}px by itself` });
  }
  return out.filter((p, i) => out.findIndex((q) => q.what === p.what) === i);
}

/** Item details never move the page (owner, 2027-01-01: "item details shifting around mobile ui"): Build, the arena puzzle, the placement puzzle. */
export async function itemDetails(page: Page, screen: Screen, take: Take) {
  await page.waitForSelector('.bag', { state: 'attached' });
  if (screen.phone) await page.locator('nav.steps button', { hasText: 'Items' }).click();
  await page.locator('.bag .item-cell:visible').first().waitFor();
  await take('details-build', { extra: await steady(page, screen, '.build-bag .item-cell', 'Build') });
  if (screen.phone) {
    // From the item list, with its message "… is in the bag".
    const rows = page.locator('.items-box .list .list-row');
    const extra: Problem[] = [];
    for (const i of [0, 7, 20]) {
      await rows.nth(i).scrollIntoViewIfNeeded();
      await markPlaces(page);
      await rows.nth(i).click();
      await page.waitForTimeout(250);
      extra.push(...(await movedSince(page, 'putting an item in the bag (Build)', true)));
    }
    await page.locator('.item-panel').scrollIntoViewIfNeeded();
    await take('details-bought', { extra });
  }
  if (!screen.phone) {
    // Two items picked in the bag stand side by side without a pin (Discord suggestion, 2027-01-02).
    await page.keyboard.press('Escape');
    const cells = page.locator('.build-bag .item-cell');
    await cells.first().click();
    await cells.last().click({ modifiers: ['Control'] });
    await page.mouse.move(2, 2);
    await page.waitForTimeout(400);
    const cards = await page.locator('.item-dock.compare > .item-drawer').count();
    await take('details-two-picked', { locked: screen.locked, extra: cards === 2 ? [] : [{ rule: 'narrow-compare', what: 'two picked items', detail: `${cards} of them in the details` }] });
    // A third: two at a time, with arrows over them (Discord suggestion, same day).
    await cells.nth(3).click({ modifiers: ['Control'] });
    await page.mouse.move(2, 2);
    await page.waitForTimeout(400);
    await take('details-three-picked', { locked: screen.locked });
    await page.getByRole('button', { name: 'The item before' }).click();
    await take('details-three-picked-before', { locked: screen.locked });
    await page.keyboard.press('Escape');
  }
  await page.route(LADDER_URL, (r) => r.fulfill({ status: 404, body: '' }));
  for (const [hash, cells, name] of [['arena-diamond-2026-12-31', '.arena-room .item-cell', 'arena'], ['r-2', '.puzzle-bag .stored-item', 'puzzle']] as const) {
    await page.evaluate((h) => (location.hash = `#puzzle=${h}`), hash);
    await page.reload();
    await page.locator(cells).first().waitFor();
    await take(`details-${name}`, { extra: await steady(page, screen, cells, name) });
  }
}
