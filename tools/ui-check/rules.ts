/**
 * What `npm run ui-check` measures on a page. Each rule is a layout mistake that has shipped here before and was only
 * found by a person looking at the site. The tests in tests/ui read styles.css as text and run without a layout
 * engine, so none of them can see these.
 *
 * `measure` runs inside the browser page: it can't use anything from outside its own body.
 */

export type RuleId =
  | 'puzzle' | 'page-scroll'
  | 'off-screen'
  | 'cut-off'
  | 'sticks-out'
  | 'covered'
  | 'squeezed-name'
  | 'uneven'
  | 'broken-picture'
  | 'low-contrast'
  | 'popout-closes'
  | 'popout-stuck'
  | 'bag-moves'
  | 'touch'
  | 'covers-bag'
  | 'far-confirm'
  | 'narrow-compare'
  | 'items-scroll'
  | 'tiny-items'
  | 'dead-space'
  | 'phone-on-computer'
  | 'text-overlap'
  | 'text-off-screen'
  | 'text-cut'
  | 'text-past-box'
  | 'text-covered'
  | 'word-broken'
  | 'shifts'
  | 'jumps'
  | 'icon-word'
  | 'page-error';

/** What to do about each one. Printed with every failure, so nobody has to look the rule up. */
export const FIX: Record<RuleId, string> = {
  puzzle: 'A row under the score puts that arrangement in the bag, and the score follows.',
  'page-scroll': 'This page must fit the window. Give the space back (smaller gaps, side by side, a shorter box) or let only the item list scroll. Never add a page scrollbar.',
  'off-screen': 'Part of this can not be reached. Fit its box into the space it has; do not hide the overflow. A popout goes through SlotHost, which keeps it on screen (fitPopout).',
  'cut-off': 'A parent with overflow hidden slices through this. Make room for it. Only a long name may be shortened, with text-overflow: ellipsis and the full name in its title.',
  covered: 'Something lies on top of this control, so a click misses it. Move one of the two.',
  'sticks-out': 'This is wider than the box it belongs to. Let it wrap (flex-wrap, max-width: 100%), or let the text in a button break onto a second line.',
  'squeezed-name': 'Only a letter or two of this name can be read. Give it its own line on narrow screens, or make the boxes beside it smaller.',
  uneven: 'These should line up and miss by a few pixels. Give them the same grid column or the same size variable, not a margin that happens to fit.',
  'broken-picture': 'The picture is missing or stretched. Fix its path, or use object-fit: contain.',
  'low-contrast': 'Text under 3:1 against its background can not be read. Use var(--text) or var(--muted) on panels, var(--on-accent) on gold.',
  'popout-closes': 'The mouse crosses a gap on its way to the popout. The bridge has to reach from every slot, including the last row (fitPopout).',
  'popout-stuck': 'A popout closes shortly after the mouse leaves it. Use SlotHost.',
  touch: 'What a finger touches is the selected item, and nothing else stays marked (components/BagGrid.tsx, byFinger).',
  'bag-moves': 'Selecting an item must not move the bag. Reserve the space for whatever appears.',
  'covers-bag': 'Item details must never cover the bag (itemFloat.ts).',
  'far-confirm': 'A question about one button opens right at it (Dialog with anchor), so the answer is a tiny mouse move away.',
  'narrow-compare': 'Two compared items need a readable width each, or one goes above the other; the name must not run under the pin.',
  'tiny-items': 'The item pictures leave their box mostly empty, or are too small to see, though fewer per row would fit (fitCols.ts: the list needs a height that does not come from its own rows).',
  'items-scroll': 'With one class, every item must show without scrolling the list (fitCols.ts).',
  'dead-space': 'The Build page fills a wide window: the bag, the Gear box and the item list all end at its bottom. Let the bag grow into the room (growCellSize), do not leave it empty.',
  'phone-on-computer': 'Zooming in on a computer must not open the phone page (PHONE in useMedia.ts).',
  'text-overlap': 'Two texts are drawn on top of each other. Give each its own room: let the row wrap (flex-wrap), or a grid column with minmax(0, 1fr).',
  'text-off-screen': 'These words leave the window. Let them wrap, or give their box min-width: 0 so it can get narrower.',
  'text-cut': 'These words are sliced off. Make room for them. Only a long name may be shortened: text-overflow: ellipsis, with the whole name in its title.',
  'text-past-box': 'The words are bigger than the pill, button, field or box they are in. Let the box grow with them (no fixed width or height), or give them a shorter text.',
  'text-covered': 'Something lies on these words. Move one of the two.',
  'word-broken': 'The box is too narrow for one of its words. Make it wider or the word shorter; never break a word in two.',
  'icon-word': 'A small picture touches the word after it, or sits higher or lower than it. Put both in a flex row with align-items: center and a gap.',
  shifts: 'Nothing on the page may move when an item is tapped or its details change. Reserve the room, or put the details where nothing is below them.',
  jumps: 'The sidebar slides, and the page beside it has to slide along (.shell, styles/arranged.css).',
  'page-error': 'The page threw an error. Fix that first; the picture can not be trusted.',
};

export interface Problem {
  rule: RuleId;
  /** Which element, in words that stay the same from run to run (no pixel numbers): the known list matches on it. */
  what: string;
  /** The measurements. */
  detail: string;
}

interface MeasureOptions {
  /** This page must fit the window: no page scrollbar, nothing past the edges. */
  locked: boolean;
}

export function measure({ locked }: MeasureOptions): Problem[] {
  const out: Problem[] = [];
  const add = (rule: RuleId, what: string, detail: string) => {
    if (!out.some((p) => p.rule === rule && p.what === what)) out.push({ rule, what, detail });
  };
  const W = window.innerWidth;
  const H = window.innerHeight;
  const px = (n: number) => `${Math.round(n * 10) / 10}px`;

  // Item lists as pictures: as big as their box allows (owner, 2026-12-30: "massive ahh bag and tiny ahh shop"). A search's few results may leave room.
  const tinyItems = () => {
    for (const list of document.querySelectorAll('.arena-shop .list.compact')) {
      const rows = [...list.children].map((e) => e.getBoundingClientRect());
      if (rows.length < 40 || !visible(list)) continue;
      const box = list.getBoundingClientRect();
      const used = (rows.at(-1)!.bottom - rows[0]!.top) / box.height;
      const side = rows[0]!.width;
      if (side < 34 || (used < 0.6 && side < 60)) add('tiny-items', 'the item list', `${px(side)} pictures use ${Math.round(100 * used)}% of the box's height`);
    }
  };

  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    return (el as HTMLElement).checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  const name = (el: Element): string => {
    const own = (el.getAttribute('aria-label') ?? el.getAttribute('title') ?? (el as HTMLElement).innerText ?? '').trim().split('\n')[0]!.slice(0, 40);
    const cls = [...el.classList].slice(0, 2).join('.');
    // The title's own words, without the counts after them ("Bag 24 placed"), and without slot numbers.
    const title = el.closest('.panel, [role=dialog], .menu')?.querySelector('h2, b');
    const box = [...(title?.childNodes ?? [])].find((c) => c.nodeType === 3 && c.textContent!.trim())?.textContent!.trim().replace(/ \d+$/, '').slice(0, 24);
    return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${own ? ` "${own}"` : ''}${box && box !== own ? ` in ${box}` : ''}`;
  };
  /** The nearest parent that hides or scrolls what doesn't fit, per axis. */
  const clipper = (el: Element, axis: 'x' | 'y'): { el: Element; scrolls: boolean } | null => {
    const fixed = getComputedStyle(el).position === 'fixed';
    if (fixed) return null;
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      const s = getComputedStyle(p);
      const o = axis === 'x' ? s.overflowX : s.overflowY;
      if (o !== 'visible') return { el: p, scrolls: o === 'auto' || o === 'scroll' };
      if (s.position === 'fixed') return null;
    }
    return null;
  };
  /** Already reported with the box around it. */
  const told = new Set<Element>();
  const parentTold = (el: Element) => {
    for (let p = el.parentElement; p; p = p.parentElement) if (told.has(p)) return true;
    return false;
  };
  const CONTROLS = 'button, a[href], input, select, textarea, [role=button], [role=option], [role=switch], [role=radio]';

  // --- the page itself
  const doc = document.documentElement;
  if (doc.scrollWidth > W + 1) add('page-scroll', 'page sideways', `${doc.scrollWidth}px wide in a ${W}px window`);
  if (locked && doc.scrollHeight > H + 1) add('page-scroll', 'page up and down', `${doc.scrollHeight}px tall in a ${H}px window`);

  // --- Pets, Skins, Skill links and Gear: as much room over the slots (from the title's words) as under them (Discord suggestions, 2027-01-01 and 02)
  for (const panel of document.querySelectorAll('.build-setup :is(.setup-pets, .setup-skins, .setup-links, .setup-gear) > .panel')) {
    const slots = [...panel.querySelectorAll('.slot-tiles .slot-tile')].filter(visible).map((e) => e.getBoundingClientRect());
    const title = panel.querySelector('h2');
    if (!slots.length || !title || !visible(panel) || panel.querySelector('.slot-popout, [aria-expanded=true]:not(.chevron)')) continue;
    const words = document.createRange();
    words.selectNodeContents(title);
    const above = Math.min(...slots.map((s) => s.top)) - words.getBoundingClientRect().bottom;
    const below = panel.getBoundingClientRect().bottom - Math.max(...slots.map((s) => s.bottom));
    if (Math.abs(above - below) > 2) add('uneven', `slots in ${title.firstChild?.textContent?.trim()}`, `${px(above)} above them, ${px(below)} below`);
  }

  // --- A message in the colour of the boxes behind it isn't seen (Discord suggestion, 2027-01-02)
  for (const toast of document.querySelectorAll('.message-toast')) {
    const boxes = [...document.querySelectorAll('.panel:not(.message-toast, .item-panel)')].filter(visible);
    if (visible(toast) && boxes.some((b) => getComputedStyle(b).backgroundColor === getComputedStyle(toast).backgroundColor)) add('low-contrast', 'the message', 'has the same colour as the boxes behind it');
  }

  // --- The empty item box: its dots in the middle (Discord suggestion, 2027-01-02)
  for (const dots of document.querySelectorAll('.item-panel .waiting-dots')) {
    const [d, b] = [dots, dots.closest('.item-panel')!].map((e) => e.getBoundingClientRect()) as [DOMRect, DOMRect];
    const off = Math.max(Math.abs(d.left + d.right - b.left - b.right), Math.abs(d.top + d.bottom - b.top - b.bottom)) / 2;
    if (visible(dots) && off > 3) add('uneven', "the empty item box's dots", `${px(off)} from its middle`);
  }

  // --- An open list stands right under its field: one of their sides lines up (Discord suggestion, 2027-01-02)
  for (const list of document.querySelectorAll('.picker-list, .ps-pop')) {
    const field = list.parentElement?.querySelector(':scope > [aria-expanded=true]');
    if (!field || !visible(list) || !visible(field)) continue;
    const [l, f] = [list.getBoundingClientRect(), field.getBoundingClientRect()];
    const atEdge = l.left < 16 || l.right > W - 16;
    if (!atEdge && Math.abs(l.left - f.left) > 2 && Math.abs(l.right - f.right) > 2) add('uneven', 'the open list and its field', `left edges ${px(Math.abs(l.left - f.left))} apart, right edges ${px(Math.abs(l.right - f.right))}`);
  }

  // --- off screen, cut off
  for (const el of document.querySelectorAll(`.panel, [role=dialog], .menu, h2, img, ${CONTROLS}`)) {
    if (!visible(el) || el.classList.contains('sr-only') || parentTold(el)) continue;
    const r = el.getBoundingClientRect();
    for (const axis of ['x', 'y'] as const) {
      const [lo, hi, end] = axis === 'x' ? [r.left, r.right, W] : [r.top, r.bottom, H];
      const clip = clipper(el, axis);
      if (!clip) {
        // Something fixed to the window can't be scrolled to.
        if ((axis === 'x' || locked || getComputedStyle(el).position === 'fixed') && (lo < -1 || hi > end + 1)) {
          add('off-screen', name(el), `${px(Math.max(-lo, hi - end))} past the ${axis === 'x' ? (lo < -1 ? 'left' : 'right') : lo < -1 ? 'top' : 'bottom'} of the window`);
          told.add(el);
        }
        continue;
      }
      if (clip.scrolls) continue;
      if (getComputedStyle(clip.el).textOverflow === 'ellipsis') continue;
      const c = clip.el.getBoundingClientRect();
      const [clo, chi] = axis === 'x' ? [c.left, c.right] : [c.top, c.bottom];
      // Fully outside is a closed fold, not a slice.
      if (hi <= clo + 1 || lo >= chi - 1) continue;
      if (lo < clo - 2 || hi > chi + 2) {
        add('cut-off', name(el), `${px(Math.max(clo - lo, hi - chi))} hidden by ${name(clip.el)}`);
        told.add(el);
      }
    }
  }
  // A box whose own content is taller than it, with nothing to scroll it.
  for (const el of document.querySelectorAll('.panel, .panel-body, .app.locked .main > *')) {
    if (!visible(el)) continue;
    const s = getComputedStyle(el);
    if (s.overflowY === 'hidden' && el.scrollHeight > el.clientHeight + 2) add('cut-off', name(el), `${el.scrollHeight - el.clientHeight}px of its content is hidden`);
    // In a page that must fit, only lists scroll. A whole box that scrolls means it got too little room,
    // unless the player gave the boxes their sizes themselves.
    if (locked && (s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 2 && !el.closest('[role=dialog], .item-float, .arranged')) add('cut-off', `${name(el)} scrolls`, `${el.scrollHeight - el.clientHeight}px of the box is out of sight`);
  }

  // --- past the edge of its own box: a notice wider than its panel, a word or picture wider than its button or frame
  for (const el of document.querySelectorAll('.panel *, .slot-popout *')) {
    if (!visible(el) || getComputedStyle(el).position !== 'static' || el.closest('svg')) continue;
    const home = el.closest('.gear-pic, .slot-tile') ?? el.parentElement!.closest('button') ?? el.closest('.slot-popout, .panel')!;
    if (home === el || !home.contains(el) || clipper(el, 'x')?.el !== clipper(home, 'x')?.el) continue;
    const [r, h] = [el.getBoundingClientRect(), home.getBoundingClientRect()];
    const pic = el.tagName === 'IMG' ? Math.max(h.top - r.top, r.bottom - h.bottom) : 0;
    const past = Math.max(h.left - r.left, r.right - h.right, pic);
    if (past > 2) add('sticks-out', name(el), `${px(past)} past ${name(home)}`);
  }
  // Loose text in a button (no element of its own).
  for (const el of document.querySelectorAll('button')) {
    if (!visible(el) || getComputedStyle(el).overflowX !== 'visible') continue;
    const h = el.getBoundingClientRect();
    for (const t of el.childNodes) {
      if (t.nodeType !== 3 || !t.textContent!.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(t);
      const r = range.getBoundingClientRect();
      const past = Math.max(h.left - r.left, r.right - h.right);
      if (r.width && past > 1) add('sticks-out', name(el), `its text goes ${px(past)} past it`);
    }
  }

  // --- a control under something else
  for (const el of document.querySelectorAll(CONTROLS)) {
    if (!visible(el) || el.classList.contains('sr-only') || getComputedStyle(el).pointerEvents === 'none') continue;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const hidden = (['x', 'y'] as const).some((axis) => {
      const c = clipper(el, axis)?.el.getBoundingClientRect();
      return c && (axis === 'x' ? x < c.left || x > c.right : y < c.top || y >= c.bottom - 2); // its frame's line, and half a pixel a scrolled box can end on
    });
    if (hidden) continue;
    const top = document.elementFromPoint(x, y);
    if (!top || el.contains(top) || top.contains(el) || el.closest('label')?.contains(top)) continue;
    // Things that are meant to lie over the page.
    if (top.closest('.message-toast, .arrange-layer, [role=dialog], .menu, .item-float, .checks-pop, .tooltip, .landing, .ps-pop, .picker-list, .dialog-backdrop') && !el.closest('[role=dialog], .menu, .item-float, .checks-pop, .ps-pop, .picker-list')) continue;
    // A list open from a picker in this same window hangs over the rest of it, like in the hero window.
    const list = top.closest('.ps-pop');
    if (list && list.closest('[role=dialog]') === el.closest('[role=dialog]')) continue;
    // A bar that stays put while the page scrolls under it.
    let bar: Element | null = locked ? null : top;
    while (bar && !['fixed', 'sticky'].includes(getComputedStyle(bar).position)) bar = bar.parentElement;
    if (bar && !bar.contains(el)) continue;
    add('covered', name(el), `under ${name(top)}`);
  }

  // --- a dialog with parts of the page lying on it: it was put in a box that stays under them (2027-01-02, the bag on the box about a build's cost)
  for (const d of document.querySelectorAll('.dialog[aria-modal=true]')) {
    if (!visible(d)) continue;
    const r = d.getBoundingClientRect();
    for (let i = 1; i < 100; i++) {
      const top = document.elementFromPoint(r.left + (r.width * (i % 10 || 0.5)) / 10, r.top + (r.height * (Math.floor(i / 10) + 0.5)) / 10);
      if (!top || d.contains(top) || top.contains(d) || top.closest('[role=dialog], .dialog-backdrop, .message-toast, .tooltip, .ps-pop, .menu, .tour-card')) continue; // a second dialog opened from this one is fine
      add('covered', name(d), `${name(top)} lies on it`);
      break;
    }
  }

  // --- words lying over a button beside them (Discord suggestion, 2026-12-31: a blessing's range under its Max button)
  for (const b of document.querySelectorAll('.panel button, [role=dialog] button')) {
    const row = b.parentElement!;
    if (!visible(b)) continue;
    const r = b.getBoundingClientRect();
    for (const el of row.querySelectorAll('span')) {
      if (b.contains(el) || el.contains(b) || el.closest('button') || getComputedStyle(el).position === 'absolute' || !visible(el)) continue;
      const pop = el.closest('.slot-popout, [role=dialog], .menu, .ps-pop'); // a popout lies over the page on purpose
      if (pop && !pop.contains(b)) continue;
      for (const t of el.childNodes) {
        if (t.nodeType !== 3 || !t.textContent!.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(t);
        // Line by line: a button may stand in the room a text's last line leaves.
        const wide = Math.max(0, ...[...range.getClientRects()].filter((o) => Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top) > 3).map((o) => Math.min(r.right, o.right) - Math.max(r.left, o.left)));
        if (wide > 3) add('covered', `${name(el)} beside ${name(b)}`, `${px(wide)} of the words lie on the button`);
      }
    }
  }

  // --- a shortened name with too little left to read, because its box is narrow or something lies over the rest
  for (const el of document.querySelectorAll('span, b, button, div')) {
    const s = getComputedStyle(el);
    if (s.textOverflow !== 'ellipsis' || !visible(el) || !el.textContent!.trim()) continue;
    const r = el.getBoundingClientRect();
    const y = r.top + r.height / 2;
    if (y < 0 || y >= H || r.left < 0 || r.right > W) continue;
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = Math.min(el.scrollWidth, range.getBoundingClientRect().width);
    // Scrolled or folded out of sight isn't squeezed.
    if ((['x', 'y'] as const).some((axis) => {
      const by = clipper(el, axis)?.el;
      const c = by?.getBoundingClientRect();
      // Down to the inside of its frame: a name scrolled to right behind the line along its bottom can't be seen either.
      return c && by && (axis === 'x' ? r.left < c.left - 1 || r.right > c.right + 1 : y < c.top + by.clientTop || y >= Math.floor(c.top + by.clientTop + by.clientHeight) - 1);
    })) continue;
    const LAYER = '.arrange-layer, [role=dialog], .menu, .item-float, .checks-pop, .tooltip, .landing, .ps-pop, .picker-list, .dialog-backdrop';
    let seen = 0;
    let over: Element | null = null;
    while (seen < Math.min(r.width, text)) {
      over = document.elementFromPoint(r.left + seen + 0.5, y);
      if (!over || !el.contains(over)) break;
      seen++;
    }
    // Under a popout or a bar that stays put: meant to be.
    if (over && !el.contains(over) && over.closest(LAYER) !== el.closest(LAYER)) continue;
    let bar: Element | null = locked ? null : over;
    while (bar && !['fixed', 'sticky'].includes(getComputedStyle(bar).position)) bar = bar.parentElement;
    if (bar && !bar.contains(el)) continue;
    const enough = 4 * parseFloat(s.fontSize); // about 7 letters
    if (seen < text - 2 && seen < enough) add('squeezed-name', name(el), `${px(seen)} of ${px(text)} can be read`);
  }

  // --- nearly lined up: boxes in one column, buttons in one row
  const near = (a: number, b: number) => Math.abs(a - b) > 1.5 && Math.abs(a - b) <= 10;
  const boxes = [...document.querySelectorAll('.main .panel')].filter((p) => visible(p) && !p.closest('[role=dialog], .item-float') && !p.parentElement?.closest('.panel'));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const [a, b] = [boxes[i]!, boxes[j]!];
      const [ra, rb] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
      const stacked = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left) > 0.6 * Math.min(ra.width, rb.width);
      if (stacked) {
        if (near(ra.left, rb.left)) add('uneven', `${name(a)} / ${name(b)}`, `left edges ${px(Math.abs(ra.left - rb.left))} apart`);
        else if (near(ra.right, rb.right)) add('uneven', `${name(a)} / ${name(b)}`, `right edges ${px(Math.abs(ra.right - rb.right))} apart`);
      }
    }
  }
  for (const row of document.querySelectorAll('.row')) {
    if (!visible(row)) continue;
    const bs = [...row.children].filter((c) => c.tagName === 'BUTTON' && visible(c)).map((el) => ({ el, r: el.getBoundingClientRect() }));
    for (let i = 1; i < bs.length; i++) {
      const [a, b] = [bs[i - 1]!, bs[i]!];
      const sameLine = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 0.5 * Math.min(a.r.height, b.r.height);
      if (sameLine && near(a.r.height, b.r.height) && Math.abs(a.r.height - b.r.height) > 3) add('uneven', `${name(a.el)} / ${name(b.el)}`, `button heights ${px(a.r.height)} and ${px(b.r.height)}`);
    }
  }

  // --- pictures
  for (const img of document.querySelectorAll('img')) {
    if (!visible(img) || !img.complete) continue;
    const src = img.getAttribute('src') ?? '';
    const file = src.startsWith('data:') ? 'a picture' : src.split('/').pop()!.replace(/-[\w-]{8}(?=\.\w+$)/, '').slice(0, 60);
    if (!img.naturalWidth) {
      add('broken-picture', `${file} in ${name(img.parentElement!)}`, 'did not load');
      continue;
    }
    const s = getComputedStyle(img);
    if (s.objectFit !== 'fill') continue;
    const w = img.clientWidth;
    const h = img.clientHeight;
    if (w < 16 || h < 16) continue; // a pixel or two on a text-size icon
    const off = w / h / (img.naturalWidth / img.naturalHeight);
    if (off > 1.08 || off < 0.92) add('broken-picture', `${file} in ${name(img.parentElement!)}`, `stretched: drawn ${w}×${h}, file is ${img.naturalWidth}×${img.naturalHeight}`);
  }

  // --- contrast, where the background is a plain colour. Any CSS colour goes through a canvas, so color-mix() works.
  const cx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;
  const rgba = (css: string): [number, number, number, number] => {
    cx.clearRect(0, 0, 1, 1);
    cx.fillStyle = css;
    cx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = cx.getImageData(0, 0, 1, 1).data;
    return [r!, g!, b!, a! / 255];
  };
  const over = (top: number[], under: number[]) => [0, 1, 2].map((i) => top[i]! * top[3]! + under[i]! * (1 - top[3]!));
  const lum = (c: number[]) => {
    const f = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!);
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement!;
    if (!n.textContent!.trim() || !visible(el) || el.closest('select, option, [disabled], .sr-only, [aria-hidden=true], [aria-disabled=true]')) continue;
    const layers: number[][] = [];
    let plain = false;
    let faded = false;
    for (let p: Element | null = el; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (Number(s.opacity) < 1) faded = true;
      const c = rgba(s.backgroundColor);
      // The sidebar's lists: the picked button is clear, its colour is the pill that slides under it.
      const pill = p.matches('.slide-item.on') ? p.closest('.slide-list')!.querySelector('.slide-pill') : null;
      if (pill) {
        if (c[3] > 0) layers.push(c);
        c.splice(0, 4, ...rgba(getComputedStyle(pill).backgroundColor));
      }
      if (s.backgroundImage !== 'none' && p !== document.body) break;
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) {
        plain = true;
        break;
      }
      if (s.position === 'absolute' && c[3] === 0) break; // lies over a picture: unknown background
    }
    if (!plain || faded) continue;
    let bg = layers.pop()!.slice(0, 3);
    while (layers.length) bg = over(layers.pop()!, bg);
    const fg = over(rgba(getComputedStyle(el).color), bg);
    const [a, b] = [lum(fg), lum(bg)];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 3) add('low-contrast', name(el), `${ratio.toFixed(1)}:1`);
  }
  tinyItems();
  return out;
}
