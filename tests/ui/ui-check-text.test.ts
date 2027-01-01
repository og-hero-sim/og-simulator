/** What `npm run ui-check` measures about words and boxes that move (owner, 2027-01-01), each on a small page that breaks it and one that doesn't. */
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openBrowser } from '../../tools/ui-check/browser';
import { markPlaces, movedSince } from '../../tools/ui-check/flows';
import { measureText } from '../../tools/ui-check/text-rules';

const browser: Browser | null = await openBrowser();
let page: Page;

describe.skipIf(!browser)('ui-check text rules (in a real browser)', () => {
  beforeAll(async () => {
    page = await browser!.newPage({ viewport: { width: 400, height: 600 } });
  });
  afterAll(() => browser!.close());

  const show = async (body: string) => {
    await page.setContent(`<style>*{box-sizing:border-box;margin:0}body{background:#0d1017;color:#fff;font:14px Arial}.pill{display:inline-block;border-radius:999px;border:1px solid #888;background:#222;padding:2px 8px}</style>${body}`);
    await page.evaluate(() => Object.assign(globalThis, { __name: (f: unknown) => f }));
  };
  const rules = async (body: string) => {
    await show(body);
    return [...new Set((await page.evaluate(measureText)).map((p) => p.rule))];
  };
  const at = (left: number, top: number, text: string, more = '') => `<span style="position:absolute;white-space:nowrap;left:${left}px;top:${top}px;${more}">${text}</span>`;

  it('words on words, but not words that scroll under a bar', async () => {
    expect(await rules(at(10, 10, 'Damage') + at(30, 14, 'Fighter'))).toEqual(['text-overlap']);
    expect(await rules(at(10, 10, 'Damage') + at(10, 30, 'Fighter'))).toEqual([]);
    const bar = (background: string) => `<div style="height:80px;overflow:auto"><div style="position:sticky;top:0;height:30px;${background}"><b>Primal Flame</b></div><p style="margin-top:-28px">Burn 9</p><div style="height:200px"></div></div>`;
    expect(await rules(bar('z-index:1;background:linear-gradient(90deg,#400,#111)'))).toEqual([]);
    expect(await rules(bar('z-index:1;background:linear-gradient(90deg,rgba(90,0,0,0.3),transparent)'))).toEqual(['text-overlap']);
  });
  it('words off the window', async () => {
    expect(await rules(at(370, 10, 'Opponent'))).toEqual(['text-off-screen']);
    expect(await rules(at(10, 10, 'Opponent', 'position:fixed;top:-9px'))).toEqual(['text-off-screen']);
    expect(await rules(at(300, 10, 'Opponent'))).toEqual([]);
  });
  it('words sliced by their box, and a shortened name that is nowhere in full', async () => {
    const box = (style: string, more = '') => `<div style="width:60px;white-space:nowrap;${style}" ${more}>Holy Night Visitor</div>`;
    expect(await rules(box('overflow:hidden'))).toEqual(['text-cut']);
    expect(await rules(box('overflow:hidden;text-overflow:ellipsis'))).toEqual(['text-cut']);
    expect(await rules(box('overflow:hidden;text-overflow:ellipsis', 'title="Holy Night Visitor"'))).toEqual([]);
    expect(await rules(box('overflow:auto'))).toEqual([]);
    // Three lines in a row made for two (Skins on the Profile page, January 2027).
    expect(await rules('<div style="width:70px;height:30px;line-height:15px;overflow:hidden;display:flex;align-items:center">Raven, Apostle of Death</div>')).toEqual(['text-cut']);
  });
  it('words that do not fit their pill, or are on two lines in it', async () => {
    const pill = (width: number, text: string, wrap = 'nowrap') => `<span class="pill" style="width:${width}px;white-space:${wrap}">${text}</span>`;
    expect(await rules(pill(50, 'Master league'))).toEqual(['text-past-box']);
    expect(await rules(pill(70, 'Master league', 'normal'))).toEqual(['text-past-box']);
    expect(await rules(pill(120, 'Master league'))).toEqual([]);
    // A small word beside a big one is still one line.
    expect(await rules('<span class="pill" style="display:inline-flex;align-items:center;gap:6px;padding:10px"><b style="font-size:18px">Gear</b><small style="font-size:10px">3 of 7</small></span>')).toEqual([]);
  });
  it('a field too narrow for what it holds or asks for', async () => {
    const field = (width: number) => `<input aria-label="Search" placeholder="Hero, item, gear" style="width:${width}px">`;
    const pick = (width: number) => `<select style="width:${width}px"><option>Typed in: Custom enemy</option></select>`;
    expect(await rules(field(60))).toEqual(['text-past-box']);
    expect(await rules(field(200))).toEqual([]);
    expect(await rules(pick(90))).toEqual(['text-past-box']);
    expect(await rules(pick(240))).toEqual([]);
  });
  it('words under something else', async () => {
    const lid = (left: number, cls = '') => `<div class="${cls}" style="position:absolute;left:${left}px;top:0;width:100px;height:40px;background:#333"></div>`;
    expect(await rules(at(10, 10, 'Build value') + lid(30))).toEqual(['text-covered']);
    expect(await rules(at(10, 10, 'Build value') + lid(200))).toEqual([]);
    expect(await rules(at(10, 10, 'Build value') + lid(30, 'slot-popout'))).toEqual([]);
  });
  it('one word broken over two lines', async () => {
    const word = (width: number) => `<div style="width:${width}px;overflow-wrap:anywhere">Resistance</div>`;
    expect(await rules(word(40))).toEqual(['word-broken']);
    expect(await rules(word(120))).toEqual([]);
  });
  it('a small picture that touches its word, or sits too high (Flameheart in the Gear list, January 2027)', async () => {
    const pic = (row: string, img = '') => `<div style="display:flex;${row}"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" style="width:20px;height:20px;${img}"><b>Flameheart</b></div>`;
    expect(await rules(pic('align-items:center'))).toEqual(['icon-word']);
    expect(await rules(pic('align-items:center;gap:6px', 'position:relative;top:-7px'))).toEqual(['icon-word']);
    expect(await rules(pic('align-items:center;gap:6px'))).toEqual([]);
    // Beside two lines, in the middle of both.
    expect(await rules(`<div style="display:flex;align-items:center;gap:6px;width:90px"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" style="width:20px;height:20px"><b>Holy Night Visitor</b></div>`)).toEqual([]);
  });
  it('a box that grows or moves when an item is picked', async () => {
    const shifts = async (grow: number) => {
      await show(`<div class="main"><section class="panel" id="a" style="height:100px"><h2>Item</h2></section><section class="panel" style="height:100px"><h2>Bag</h2></section></div>`);
      await markPlaces(page);
      await page.evaluate((h) => void (document.querySelector<HTMLElement>('#a')!.style.height = `${h}px`), 100 + grow);
      return [...new Set((await movedSince(page, 'picking an item', true)).map((p) => p.rule))];
    };
    expect(await shifts(80)).toEqual(['shifts']);
    expect(await shifts(0)).toEqual([]);
  });
});
