/** Layout rules that live in CSS only (user, 2026-12-12). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '..', '..', 'src', 'ui', 'styles.css'), 'utf8');
const rule = (sel: string) => css.split('\n').filter((l) => l.startsWith(sel)).join('\n');

describe('styles', () => {
  it("the Sort menu's Rarity submenu opens downward, inside the menu's width (never off screen)", () => {
    expect(rule('.menu.submenu')).toMatch(/top: 100%/);
    expect(rule('.menu.submenu')).toMatch(/right: 0/);
    expect(rule('.menu.submenu')).not.toMatch(/left: 100%/);
  });
  it("a skin row's tick box is centred on the skin picture", () => {
    expect(rule('.skin-row > label.check-line:first-child {')).toMatch(/align-items: center/);
  });
});

describe('storage look', () => {
  it('thin diagonal lines on one flat fill, no shading (user, 2026-12-13: the lines were never the issue)', () => {
    const block = css.slice(css.indexOf('\n.storage {', css.indexOf('Bag + storage frame')));
    const storage = block.slice(0, block.indexOf('}'));
    expect(storage).toMatch(/shape-rendering='crispEdges'/);
    expect(storage).not.toMatch(/repeating-linear-gradient/);
    expect(storage).not.toMatch(/box-shadow/);
  });
});

describe('batch 4 looks', () => {
  it('pets and skins get a rarity border like the hero cards', () => {
    expect(rule('.pic-frame')).toMatch(/border: 2px solid .*var\(--rc/);
  });
  it('hero popup blessing rows use a fixed column for the range hint so rows line up', () => {
    expect(rule('.blessing-row {')).toMatch(/grid-template-columns: minmax\(0, 1fr\) 122px 60px 76px auto/);
  });
  it("on phones a blessing's name has the first line, with only its possible values beside it, and the Profile page is one column", () => {
    const phone = css.slice(css.indexOf('/* Phones: the name gets the first line'));
    expect(phone).toMatch(/^[^\n]*\n@media \(max-width: 820px\) \{[^@]*\.blessing-row > \.pic-select:first-child \{ grid-column: 1 \/ 3; \}/);
    expect(phone).toMatch(/\.blessing-row \.blessing-range \{ grid-column: 3; grid-row: 1;/);
    expect(css).toMatch(/@media \(max-width: 820px\) \{ \.profile-page \{ grid-template-columns: minmax\(0, 1fr\); \} \}/);
  });
  it('the Profile entry in the sidebar has an outline, also on hover', () => {
    expect(rule('.side-item.side-profile')).toMatch(/:hover/);
    expect(rule('.side-item.side-profile')).toMatch(/border-color: var\(--border-strong/);
  });
});

describe('recipes', () => {
  it("a product row doesn't wrap; long names shorten", () => {
    expect(rule('.recipe-makes .recipe-line')).toMatch(/flex-wrap: nowrap/);
    expect(rule('.recipe-name')).toMatch(/text-overflow: ellipsis/);
  });
});

describe('rarity pickers', () => {
  it("names take their own option's colour, not the row's", () => {
    expect(rule('.rarity-pick .ps-name')).toMatch(/color: var\(--oc/);
    expect(css).not.toMatch(/\.rarity-pick \.ps-name \{ color: var\(--rc\)/);
  });
});

describe('sidebar', () => {
  it('entries switch colour at once (a battle starting right after Fight froze a fade half-way)', () => {
    expect(rule('.side-item, .side-page {')).toMatch(/transition: none/);
  });
});

describe('items list compact view', () => {
  it('the list sets its tiles per row (fitCols.ts, or a number from Settings), pictures filling most of each tile', () => {
    expect(rule('.list.compact {')).toMatch(/repeat\(var\(--compact-cols, 10\), minmax\(0, 1fr\)\)/);
    expect(rule('.list.compact .list-row .icon {')).toMatch(/width: 66%/);
  });
});

describe('the stylesheet builds', () => {
  it('parses with the minifier the build uses (a stray "}" broke the deploy, 2026-12-12)', async () => {
    const { transform } = await import('lightningcss');
    expect(() => transform({ filename: 'styles.css', code: Buffer.from(css), minify: true })).not.toThrow();
  });
});

describe('wide Build page (user, 2026-12-13)', () => {
  it('Gear spans under the left column and the bag; Pets has its title above the slots like Skins', () => {
    expect(css).toMatch(/\.main\.build > \.build-gear \{ grid-column: 1 \/ 3; grid-row: 3;/);
    expect(css).toMatch(/\.setup-pets\.compact > \.panel \{ display: block; \}\n\.setup-pets\.compact > \.panel > \.panel-head \{ display: flex; \}/);
    expect(css).not.toMatch(/\.build-gear\.compact \.slot-tiles\.gear-grid \{ grid-template-columns: repeat\(6/);
  });
});
