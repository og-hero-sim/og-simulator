/** The layout rules of `npm run ui-check`, each on a small page that breaks it and one that doesn't. */
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openBrowser } from '../../tools/ui-check/browser';
import { measure, type RuleId } from '../../tools/ui-check/rules';

const browser: Browser | null = await openBrowser();
let page: Page;

describe.skipIf(!browser)('ui-check rules (in a real browser)', () => {
  beforeAll(async () => {
    page = await browser!.newPage({ viewport: { width: 800, height: 600 } });
  });
  afterAll(() => browser!.close());

  const rules = async (body: string, locked = true): Promise<RuleId[]> => {
    await page.setContent(`<style>*{box-sizing:border-box;margin:0}body{background:#0d1017;color:#fff}.panel{background:#151a24}</style>${body}`);
    await page.evaluate(() => Object.assign(globalThis, { __name: (f: unknown) => f }));
    return [...new Set((await page.evaluate(measure, { locked })).map((p) => p.rule))];
  };
  const panel = (style: string, inner = '') => `<div class="panel" style="position:absolute;${style}"><h2>Box</h2>${inner}</div>`;

  it('a tidy page has no problems', async () => {
    expect(await rules(`<div class="main">${panel('left:10px;top:10px;width:200px;height:100px', '<button>Go</button>')}${panel('left:10px;top:120px;width:200px;height:100px')}</div>`)).toEqual([]);
  });
  it('a page taller than the window, only where the page must fit', async () => {
    const tall = '<div style="height:900px"></div>';
    expect(await rules(tall)).toEqual(['page-scroll']);
    expect(await rules(tall, false)).toEqual([]);
  });
  it('a popout past the right edge (every picker on windows under 1481px, December 2026)', async () => {
    expect(await rules('<div role="dialog" style="position:fixed;left:700px;top:0;width:300px;height:50px">Pets</div>')).toEqual(['off-screen']);
  });
  it('a phone sheet whose top is above the window: it is fixed, so nobody can scroll to it (blessings, December 2026)', async () => {
    const sheet = (top: number) => `<div role="dialog" style="position:fixed;left:8px;top:${top}px;width:300px;height:200px">Blessings</div>`;
    expect(await rules(sheet(-40), false)).toEqual(['off-screen']);
    expect(await rules(sheet(8), false)).toEqual([]);
  });
  it('a box sliced by a parent that hides the overflow, but not a row scrolled out of a list', async () => {
    const list = (o: string) => `<div style="height:50px;overflow:${o}"><button style="display:block;height:80px">Row</button></div>`;
    expect(await rules(list('hidden'))).toEqual(['cut-off']);
    expect(await rules(list('auto'))).toEqual([]);
  });
  it('a control under another box', async () => {
    expect(await rules(`<button style="position:absolute;left:0;top:0;width:80px;height:30px">Go</button>${panel('left:0;top:0;width:200px;height:100px')}`)).toEqual(['covered']);
  });
  it('a name squeezed to a letter or two, or mostly under the box beside it (blessings on phones, December 2026)', async () => {
    const name = (w: number) => `<span style="display:block;width:${w}px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">All Damage Increase</span>`;
    const beside = (left: number) => `<div style="position:absolute;left:${left}px;top:0;width:100px;height:30px;background:#222"></div>`;
    expect(await rules(name(25))).toEqual(['squeezed-name']);
    expect(await rules(name(120) + beside(25))).toEqual(['squeezed-name']);
    expect(await rules(name(120) + beside(120))).toEqual([]);
    expect(await rules(name(300))).toEqual([]);
    // The see-through layer behind a question at its button (Clear all) lies over the whole page.
    expect(await rules(`${name(120)}<div class="dialog-backdrop" style="position:fixed;inset:0"></div>`)).toEqual([]);
  });
  it('a name scrolled to right behind the line along the bottom of its list is out of sight, not squeezed', async () => {
    const name = '<span style="display:block;height:20px;width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Celestial Shield</span>';
    // Its middle, 50px down, is on the 2px line that starts at 49.
    expect(await rules(`<div style="height:51px;border-bottom:2px solid #555;overflow:auto"><div style="height:40px"></div>${name}<div style="height:40px"></div></div>`)).toEqual([]);
  });
  it('boxes in one column whose edges miss by a few pixels; far apart is a layout, not a mistake', async () => {
    const pair = (left: number) => `<div class="main">${panel('left:10px;top:0;width:200px;height:50px')}${panel(`left:${left}px;top:60px;width:200px;height:50px`)}</div>`;
    expect(await rules(pair(14))).toEqual(['uneven']);
    expect(await rules(pair(60))).toEqual([]);
  });
  it('slots of Pets, Skins, Skill links or Gear closer to one end of their box (Discord suggestions, 2027-01-01 and 02)', async () => {
    const pets = (under: number) => `<div class="build-setup"><div class="setup-pets"><div class="panel" style="width:200px"><h2 style="font-size:16px;line-height:20px;margin:0">Pets</h2><div class="slot-tiles" style="padding:20px 0 ${under}px"><div class="slot-tile" style="height:50px"></div></div></div></div></div>`;
    expect(await rules(pets(8))).toEqual(['uneven']);
    expect(await rules(pets(16))).toEqual(['uneven']);
    expect(await rules(pets(20))).toEqual([]);
  });
  it('a message in the colour of the boxes behind it (Discord suggestion, 2027-01-02)', async () => {
    const message = (bg: string) => `<div class="panel" style="position:absolute;left:0;top:0;width:300px;height:200px;background:#171b26"></div><div class="panel message-toast" style="position:absolute;left:20px;top:220px;width:200px;height:40px;background:${bg};color:#fff">Saved</div>`;
    expect(await rules(message('#171b26'))).toEqual(['low-contrast']);
    expect(await rules(message('#4a3c24'))).toEqual([]);
  });
  it('an open list beside its field instead of under it (Discord suggestion, 2027-01-02)', async () => {
    const list = (left: number) => `<div style="position:absolute;left:100px;top:20px;width:300px"><button aria-expanded="true" style="display:block;width:300px;height:30px">test</button><div class="picker-list" style="position:absolute;left:${left}px;top:34px;width:260px;height:80px"></div></div>`;
    expect(await rules(list(-40))).toEqual(['uneven']);
    expect(await rules(list(0))).toEqual([]);
  });
  it('buttons in one row with different heights', async () => {
    const row = (h: number) => `<div class="row" style="display:flex;align-items:center"><button style="height:30px">Fight</button><button style="height:${h}px">Clear</button></div>`;
    expect(await rules(row(24))).toEqual(['uneven']);
    expect(await rules(row(30))).toEqual([]);
  });
  it('a missing picture', async () => {
    expect(await rules('<img src="data:image/png;base64,xx" style="width:40px;height:40px">')).toEqual(['broken-picture']);
  });
  it('dark text on a dark panel', async () => {
    expect(await rules(panel('left:0;top:0;width:200px;height:90px', '<span style="color:#333">Build</span>'))).toEqual(['low-contrast']);
  });
});
