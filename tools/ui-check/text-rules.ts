/**
 * What `npm run ui-check` measures about words (owner, 2027-01-01: "I should never ever see stuff like overlapping text, text
 * running off the screen or box, text that can't fit it its pill"). rules.ts looks at boxes and controls; this looks at every
 * line of text a player can see, where its letters really are.
 *
 * `measureText` runs inside the browser page: it can't use anything from outside its own body.
 */
import type { Problem, RuleId } from './rules';

export function measureText(): Problem[] {
  const out: Problem[] = [];
  const add = (rule: RuleId, what: string, detail: string) => {
    if (!out.some((p) => p.rule === rule && p.what === what)) out.push({ rule, what, detail });
  };
  const W = window.innerWidth;
  const H = window.innerHeight;
  const px = (n: number) => `${Math.round(n * 10) / 10}px`;

  // Marks that let clicks through are on the page all the same: elementsFromPoint leaves them out otherwise.
  const see = document.createElement('style');
  see.textContent = '* { pointer-events: auto !important }';
  document.head.append(see);

  const styles = new Map<Element, CSSStyleDeclaration>();
  const css = (el: Element) => {
    let s = styles.get(el);
    if (!s) styles.set(el, (s = getComputedStyle(el)));
    return s;
  };
  const alpha = (color: string) => {
    if (color === 'transparent') return 0;
    const parts = color.match(/[\d.]+%?/g) ?? [];
    const last = /\/|rgba/.test(color) ? parts.at(-1)! : '1';
    return last.endsWith('%') ? parseFloat(last) / 100 : Number(last);
  };
  /** Words that stay the same from run to run: digits become #, so another number isn't another problem. */
  const name = (el: Element, words: string) => {
    const box = el.closest('.panel, [role=dialog], .menu, .slot-popout, .item-dock, nav, header');
    const title = box?.querySelector('h2, h3, b')?.textContent?.trim().replace(/\d+/g, '#').slice(0, 24) ?? box?.classList[0];
    const cls = [...el.classList].slice(0, 2).join('.') || [...(el.parentElement?.classList ?? [])].slice(0, 1).join('');
    const said = words.trim().replace(/\s+/g, ' ').replace(/\d[\d.,]*/g, '#').slice(0, 40);
    return `"${said}" (${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${title && !title.startsWith(said) ? ` in ${title}` : ''})`;
  };
  interface Box { left: number; right: number; top: number; bottom: number }
  const cross = (a: Box, b: Box): Box => ({ left: Math.max(a.left, b.left), right: Math.min(a.right, b.right), top: Math.max(a.top, b.top), bottom: Math.min(a.bottom, b.bottom) });
  const wide = (b: Box) => b.right - b.left;
  const tall = (b: Box) => b.bottom - b.top;
  const ALL: Box = { left: -1e6, right: 1e6, top: -1e6, bottom: 1e6 };

  /** What the parents let through, and whether what's missing can be scrolled to. */
  interface Hole { shown: Box; hard: Box; dots: boolean; fixed: boolean }
  const holes = new Map<Element, Hole>();
  const hole = (el: Element): Hole => {
    const known = holes.get(el);
    if (known) return known;
    const s = css(el);
    const up = el.parentElement;
    const fixed = s.position === 'fixed';
    const from: Hole = !up || el === document.body || fixed ? { shown: ALL, hard: ALL, dots: false, fixed } : hole(up);
    let { shown, hard, dots } = from;
    if (el !== document.body && el !== document.documentElement && (s.overflowX !== 'visible' || s.overflowY !== 'visible')) {
      const r = el.getBoundingClientRect();
      const own: Box = { left: s.overflowX === 'visible' ? -1e6 : r.left, right: s.overflowX === 'visible' ? 1e6 : r.right, top: s.overflowY === 'visible' ? -1e6 : r.top, bottom: s.overflowY === 'visible' ? 1e6 : r.bottom };
      shown = cross(shown, own);
      const rolls = (o: string) => o === 'auto' || o === 'scroll';
      hard = cross(hard, { left: rolls(s.overflowX) ? -1e6 : own.left, right: rolls(s.overflowX) ? 1e6 : own.right, top: rolls(s.overflowY) ? -1e6 : own.top, bottom: rolls(s.overflowY) ? 1e6 : own.bottom });
      // Inside a list that scrolls, an outer box that hides the rest isn't what cuts a row: the list is.
      if (rolls(s.overflowY)) hard = { ...hard, top: -1e6, bottom: 1e6 };
      if (rolls(s.overflowX)) hard = { ...hard, left: -1e6, right: 1e6 };
      if (s.textOverflow === 'ellipsis' || s.webkitLineClamp !== 'none') dots = true;
    }
    const made = { shown, hard, dots, fixed: from.fixed || fixed };
    holes.set(el, made);
    return made;
  };

  interface Line { node: Node; el: Element; words: string; /** Where the letters are: the line's box without its spare height. */ ink: Box; all: Box }
  const lines: Line[] = [];
  const pen = document.createElement('canvas').getContext('2d')!;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement!;
    const words = n.textContent!;
    if (!words.trim() || el.closest('script, style, option, .sr-only, svg title')) continue;
    if (!(el as HTMLElement).checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    // Turned or still sliding in: its box says nothing about its letters.
    if (el.closest('.message-toast, .leaving')) continue;
    const s = css(el);
    const size = parseFloat(s.fontSize);
    if (size < 1 || alpha(s.color) < 0.05) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    pen.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const m = pen.measureText(words.trim());
    const up = m.fontBoundingBoxAscent || size;
    const down = m.fontBoundingBoxDescent || size * 0.25;
    for (const r of range.getClientRects()) {
      if (r.width < 1 || r.height < 1) continue;
      const scale = r.height / (up + down); // the whole box may be drawn smaller (zoom, transform)
      const base = r.top + up * scale;
      // The widest it can go: letters like g below the line, capitals above it.
      const all: Box = { left: r.left, right: r.right, top: base - Math.min(m.actualBoundingBoxAscent, up) * scale, bottom: base + Math.min(Math.max(0, m.actualBoundingBoxDescent), down) * scale };
      const ink = cross(all, hole(el).shown);
      lines.push({ node: n, el, words, ink, all });
    }
    // One word broken in two because its box is too narrow for it.
    const own = words.match(/[\p{L}\p{N}]{4,}/gu) ?? [];
    let from = 0;
    for (const word of own) {
      const at = words.indexOf(word, from);
      from = at + word.length;
      range.setStart(n, at);
      range.setEnd(n, from);
      const rows = new Set([...range.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.top)));
      if (rows.size > 1 && wide(cross(range.getBoundingClientRect(), hole(el).shown)) > 1 && !el.closest('textarea, code, .code, input')) add('word-broken', name(el, words), `"${word}" is split over ${rows.size} lines`);
    }
  }

  const seen = lines.filter((l) => wide(l.ink) > 1 && tall(l.ink) > 1);

  for (const l of lines) {
    const { el, all, ink, words } = l;
    const h = hole(el);
    // Folded away or scrolled out of sight altogether.
    if (wide(ink) <= 1 || tall(ink) <= 1) continue;
    // --- past the window
    const over = Math.max(-ink.left, ink.right - W);
    if (over > 1) add('text-off-screen', name(el, words), `${px(over)} past the ${ink.left < 0 ? 'left' : 'right'} edge of the window`);
    if (h.fixed) {
      const past = Math.max(-ink.top, ink.bottom - H);
      if (past > 2) add('text-off-screen', name(el, words), `${px(past)} past the ${ink.top < 0 ? 'top' : 'bottom'} of the window`);
    }
    // --- sliced by a box that hides the rest, with no dots to say so
    if (!h.dots) {
      const side = Math.max(h.hard.left - all.left, all.right - h.hard.right);
      const edge = Math.max(h.hard.top - all.top, all.bottom - h.hard.bottom);
      if (side > 1.5) add('text-cut', name(el, words), `${px(side)} of it is hidden at the side`);
      else if (edge > 2) add('text-cut', name(el, words), `${px(edge)} of the letters is hidden at the ${h.hard.top - all.top > 2 ? 'top' : 'bottom'}`);
    }
  }
  // Shortened with dots: the whole text has to be somewhere (title, or what a screen reader says).
  for (const el of document.querySelectorAll('body *')) {
    const s = css(el);
    if (s.textOverflow !== 'ellipsis' || s.overflowX === 'visible' || el.scrollWidth <= el.clientWidth + 1 || !el.textContent!.trim() || el instanceof HTMLInputElement) continue;
    if (!(el as HTMLElement).checkVisibility({ opacityProperty: true, visibilityProperty: true }) || !el.clientWidth) continue;
    if (!el.closest('[title], [aria-label], [aria-describedby]')) add('text-cut', name(el, el.textContent!), 'shortened, and the whole text is nowhere (give it a title)');
  }

  // --- out of its own pill, badge, button or box: the nearest parent that is drawn
  const drawn = (el: Element) => {
    const s = css(el);
    const border = ['Top', 'Right', 'Bottom', 'Left'].every((d) => parseFloat(s[`border${d}Width` as 'borderTopWidth']) > 0 && s[`border${d}Style` as 'borderTopStyle'] !== 'none' && alpha(s[`border${d}Color` as 'borderTopColor']) > 0.05);
    return border || alpha(s.backgroundColor) > 0.05 || s.backgroundImage !== 'none';
  };
  for (const { el, words, ink } of seen) {
    if (hole(el).dots) continue; // shortened on purpose: the box ends the dots
    let box: Element | null = el;
    while (box && box !== document.body && (!drawn(box) || css(box).display === 'inline')) box = box.parentElement;
    if (!box || box === document.body || box === document.documentElement) continue;
    // Placed there on purpose, like a mark on a corner: the next parent is not its box.
    let free = false;
    for (let p: Element | null = el; p && p !== box; p = p.parentElement) if (['absolute', 'fixed'].includes(css(p).position)) free = true;
    if (free) continue;
    const r = box.getBoundingClientRect();
    const s = css(box);
    const side = Math.max(r.left + parseFloat(s.borderLeftWidth) - ink.left, ink.right - r.right + parseFloat(s.borderRightWidth));
    const edge = Math.max(r.top - ink.top, ink.bottom - r.bottom);
    if (side > 0.9) add('text-past-box', name(el, words), `${px(side)} past the side of its ${[...box.classList].slice(0, 2).join('.') || box.tagName.toLowerCase()}`);
    else if (edge > 1) add('text-past-box', name(el, words), `${px(edge)} past the ${ink.top < r.top ? 'top' : 'bottom'} of its ${[...box.classList].slice(0, 2).join('.') || box.tagName.toLowerCase()}`);
    // A round pill holds one line. Two in it means it got too narrow.
    const round = parseFloat(s.borderTopLeftRadius);
    if (round >= 20 && r.height < 90 && box.textContent!.trim().length < 60) {
      const inside = seen.filter((l) => box!.contains(l.el));
      const two = inside.some((a) => inside.some((b) => b.all.top >= a.all.bottom - 1));
      const fontSize = parseFloat(css(el).fontSize);
      if (two && r.height > fontSize * 2.6 && css(box).flexDirection !== 'column') add('text-past-box', name(el, words), 'its pill is too narrow: the words are on two lines');
    }
  }
  // What's typed or picked in a field shows whole.
  for (const el of document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input:not([type=checkbox], [type=radio], [type=range], [type=file], [type=color]), select')) {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || el.closest('.sr-only') || el.clientWidth < 2) continue;
    const s = css(el);
    const text = el instanceof HTMLSelectElement ? (el.selectedOptions[0]?.textContent ?? '') : el.value || el.placeholder;
    pen.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const room = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - (el instanceof HTMLSelectElement && s.appearance !== 'none' ? 18 : 0);
    const need = pen.measureText(text).width;
    if (text && need > room + 1.5 && !(el instanceof HTMLInputElement && el.value.length > 40)) add('text-past-box', name(el, el.getAttribute('aria-label') ?? text), `"${text.slice(0, 30)}" needs ${px(need)}, the field has ${px(room)}`);
  }

  // --- words on words, and words under something else
  /** A gradient nothing shows through. A picture can have holes, so it never counts. */
  const solidImage = (image: string) => image.includes('gradient(') && !image.includes('url(') && !image.includes('transparent') && (image.match(/\b(?:rgba?|color|hsla?|okl\w+|lab|lch)\([^()]*\)/g) ?? []).every((c) => alpha(c) >= 0.9);
  /** What is painted at a point, from the top down to the first thing that hides the rest. */
  const painted = (x: number, y: number) => {
    const list: Element[] = [];
    for (const e of document.elementsFromPoint(x, y)) {
      list.push(e);
      const s = css(e);
      if (Number(s.opacity) >= 0.9 && (alpha(s.backgroundColor) >= 0.7 || solidImage(s.backgroundImage))) break;
    }
    return list;
  };
  const inView = seen.filter((l) => l.ink.right > 0 && l.ink.left < W && l.ink.bottom > 0 && l.ink.top < H);
  const cells = new Map<string, Line[]>();
  const pairs = new Set<string>();
  const no = new Map(inView.map((l, i) => [l, i]));
  for (const a of inView) {
    const near = new Set<Line>();
    for (let x = Math.floor(a.ink.left / 80); x <= a.ink.right / 80; x++) for (let y = Math.floor(a.ink.top / 40); y <= a.ink.bottom / 40; y++) {
      const k = `${x}/${y}`;
      for (const b of cells.get(k) ?? []) near.add(b);
      cells.set(k, [...(cells.get(k) ?? []), a]);
    }
    for (const b of near) {
      const c = cross(a.ink, b.ink);
      if (a.node === b.node || wide(c) <= 1.5 || tall(c) <= 2) continue;
      const pair = `${no.get(a)}-${no.get(b)}`;
      if (pairs.has(pair)) continue;
      pairs.add(pair);
      const [x, y] = [(c.left + c.right) / 2, (c.top + c.bottom) / 2];
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const at = painted(x, y);
      if (at.includes(a.el) && at.includes(b.el)) add('text-overlap', `${name(a.el, a.words)} on ${name(b.el, b.words)}`, `${px(wide(c))} × ${px(tall(c))} on each other`);
    }
  }
  const LAYER = '.arrange-layer, [role=dialog], [role=listbox], .menu, .item-float, .checks-pop, .tooltip, .landing, .ps-pop, .picker-list, .dialog-backdrop, .slot-popout, .sidebar, .drag-layer, .message-toast, .tour, .remove-overlay';
  const under = (on: Element | null, el: Element) => {
    const layer = on?.closest(LAYER);
    return !!layer && !layer.contains(el);
  };
  for (const l of inView) {
    // A line scrolled away to its last pixel isn't under anything: boxes end on whole pixels, so that one can be its neighbour's.
    if (tall(l.ink) < 2 && tall(l.all) >= 4) continue;
    const y = (l.ink.top + l.ink.bottom) / 2;
    if (y < 0 || y >= H) continue;
    let hidden = 0;
    let by: Element | null = null;
    const steps = Math.max(3, Math.min(12, Math.round(wide(l.ink) / 8)));
    for (let i = 0; i < steps; i++) {
      const x = l.ink.left + ((i + 0.5) * wide(l.ink)) / steps;
      if (x < 0 || x >= W) continue;
      // Most lines are on top, or under an open window: no need to list all that lies below, which takes long on a page with thousands of elements.
      const first = document.elementFromPoint(x, y);
      if (l.el.contains(first) || under(first, l.el)) continue;
      const top = painted(x, y);
      if (top.some((e) => e === l.el || l.el.contains(e))) continue;
      const on = top[0];
      if (!on || on.contains(l.el) || on.closest('.dot')) continue; // a dot is a mark on a corner
      // A bar that stays put while the page or a list scrolls under it.
      let bar: Element | null = on;
      while (bar && !['fixed', 'sticky'].includes(css(bar).position)) bar = bar.parentElement;
      if (bar && !bar.contains(l.el)) continue;
      hidden++;
      by = on;
    }
    if (by && hidden / steps > 0.15) add('text-covered', name(l.el, l.words), `${Math.round((100 * hidden) / steps)}% of it is under ${by.tagName.toLowerCase()}${by.classList.length ? `.${by.classList[0]}` : ''}`);
  }
  // --- a small picture and the word right after it: room between them, and on one height
  for (const img of document.querySelectorAll('img, .thumb')) {
    if (img.parentElement!.closest('.thumb') || !(img as HTMLElement).checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const r = img.getBoundingClientRect();
    if (r.width < 8 || r.height < 8 || r.height > 34 || r.bottom < 0 || r.top > H) continue;
    const row = img.parentElement!.textContent!.trim() ? img.parentElement! : img.parentElement!.parentElement!;
    let next: Line | undefined;
    for (const l of inView) {
      if (!row.contains(l.el) || img.contains(l.el) || l.all.left < r.left + r.width / 2 || l.all.left > r.right + 12) continue;
      if (Math.min(r.bottom, l.all.bottom) - Math.max(r.top, l.all.top) < tall(l.all) / 2) continue;
      if (!next || l.all.left < next.all.left) next = l;
    }
    if (!next) continue;
    // A mark on the picture (a count, a lock) is placed there on purpose.
    let mark = false;
    for (const from of [img, next.el]) for (let p: Element | null = from; p && p !== row; p = p.parentElement) if (css(p).position === 'absolute') mark = true;
    if (mark) continue;
    const gap = next.all.left - r.right;
    if (!/[\p{L}\p{N}]/u.test(next.words)) continue; // dots and dashes have a height of their own
    // On the height of its own line, or in the middle of all the lines beside it.
    let column: Element = next.el;
    while (!column.parentElement!.contains(img)) column = column.parentElement!;
    const beside = lines.filter((l) => l.el === next.el || (!column.contains(img) && column.contains(l.el)) || (row.contains(l.el) && Math.abs(l.all.left - next.all.left) < 2));
    const from = (top: number, bottom: number) => (r.top + r.bottom - top - bottom) / 2;
    const own = from(next.all.top, next.all.bottom);
    const all = from(Math.min(...beside.map((l) => l.all.top)), Math.max(...beside.map((l) => l.all.bottom)));
    const off = Math.abs(own) < Math.abs(all) ? own : all;
    if (gap < 1) add('icon-word', name(next.el, next.words), `${px(gap)} between the picture and the word`);
    else if (Math.abs(off) > 4) add('icon-word', name(next.el, next.words), `its picture is ${px(Math.abs(off))} too ${off < 0 ? 'high' : 'low'}`);
  }
  see.remove();
  return out;
}
