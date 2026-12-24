import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import type { RgbaImage } from '../../src/engine/screenshot/image';
import { classify, decodeImage, encodePng, imageTokens, markTapped, prepareShot, regionBox, traitIcons } from '../src/images';

const cfg = loadConfig();
const fx = (name: string) => decodeImage(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

describe('sorting screenshots (real phone screenshots, 1080 × 2340)', () => {
  it.each([
    ['ch1-battle.jpg', 'battle', undefined],
    ['ch66-battle.jpg', 'battle', undefined],
    ['ch1-bag-tooltip.jpg', 'enemy', false],
    ['ch66-bag-tooltip.jpg', 'enemy', false],
    ['ch1-card.jpg', 'card', true],
    ['ch66-card.jpg', 'card', true],
    ['ch1-power.jpg', 'result', undefined],
    ['ch66-power.jpg', 'result', undefined],
  ])('%s is a %s screen (name banner clear: %s)', (file, kind, nameVisible) => {
    const c = classify(fx(file), cfg);
    expect(c.kind).toBe(kind);
    expect(c.nameVisible).toBe(nameVisible);
  });

  it('finds the 6 × 5 enemy bag on enemy screens', () => {
    const g = classify(fx('ch66-bag-tooltip.jpg'), cfg).grid!;
    expect([g.cols, g.rows]).toEqual([6, 5]);
    expect(g.x).toBeCloseTo(273, -1);
  });

  it('cuts small crops: far fewer image tokens than the whole screenshot', () => {
    const whole = imageTokens(1080, 2340);
    const shots = ['ch66-battle.jpg', 'ch66-bag-tooltip.jpg', 'ch66-card.jpg', 'ch66-power.jpg'].map((f, i) => prepareShot(fx(f), i + 1, cfg));
    expect(shots.map((s) => s.crops.map((c) => c.role))).toEqual([['header'], ['enemy'], ['card', 'bag', 'name'], ['header', 'power']]);
    const tokens = shots.flatMap((s) => s.crops).reduce((t, c) => t + imageTokens(c.width, c.height), 0);
    expect(tokens).toBeLessThan((whole * 4) / 2.5);
    // The enemy crop keeps the trait icons (above the bag) and the bag itself.
    const enemy = shots[1]!.crops[0]!;
    expect(enemy.height).toBeGreaterThan(9 * shots[1]!.grid!.pitch);
  });

  it('keeps the whole trait tooltip on phones that draw the bag smaller (submission 49)', () => {
    // That phone's bag, measured on its screenshot: the tooltip starts at the edge of the screen, 3.4 cells left of the bag.
    const img = { width: 1080, height: 2340, data: new Uint8ClampedArray(0) };
    const box = regionBox(img, { x: 289.6, y: 983.3, pitch: 84.36, cols: 6, rows: 5, confidence: 1 } as never, cfg.crops.enemy);
    expect([box.x, box.x + box.w]).toEqual([0, 1080]);
  });

  it('cuts trait icons as squares, one per trait', () => {
    const img = fx('ch66-bag-tooltip.jpg');
    const icons = traitIcons(img, classify(img, cfg).grid!, cfg, 2);
    expect(icons).toHaveLength(2);
    expect(icons[0]!.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  });

  it('sends unknown screens whole but smaller', () => {
    const blank = { width: 1080, height: 2340, data: new Uint8ClampedArray(1080 * 2340 * 4) };
    const s = prepareShot(decodeImage(encodePng(blank)), 1, cfg);
    expect(s.kind).toBe('unknown');
    expect(s.crops[0]!.height).toBeLessThanOrEqual(1200);
  });

  it('refuses files that are not pictures', () => {
    expect(() => decodeImage(new Uint8Array([1, 2, 3]))).toThrow(/PNG or JPEG/);
  });
});

describe('finding the tapped item by its white outline', () => {
  const shots = (...names: string[]) => names.map((f, i) => prepareShot(fx(f), i + 1, cfg));

  it('tells two same-looking Snowballs apart, next to a shiny ring', () => {
    const s = shots('ch66-bag-tooltip.jpg', 'ch66-card.jpg', 'ch66-card-snowball-d2.jpg', 'ch66-card-snowball-b3.jpg');
    markTapped(s);
    expect(s.map((x) => x.tapped)).toEqual([undefined, ['B2'], ['D2'], ['B3']]);
    expect(s[2]!.crops[0]!.label).toBe('screenshot 3: item card (the tapped item, outlined in white in the bag, is at cell D2)');
  });

  it('finds every cell of a bigger item', () => {
    const s = shots('ch1-bag-tooltip.jpg', 'ch1-card.jpg');
    markTapped(s);
    expect(s[1]!.tapped).toEqual(['B2', 'B3']);
  });

  it('finds the L-shaped axes of submission 49, even on small blurry copies of the screenshots', () => {
    const s = shots('ch152-card-axe-upper.jpg', 'ch152-card-axe-lower.jpg');
    markTapped(s);
    expect(s.map((x) => x.tapped)).toEqual([['C2', 'D2', 'C3'], ['B4', 'B5', 'C5']]);
  });

  it('finds the exact cells of items that are not rectangles, whichever way they are turned', () => {
    const base = fx('ch66-bag-tooltip.jpg');
    const g = classify(base, cfg).grid!;
    /** An axe like the Pulverizing Hand Axe: a wide head and a thin handle, with the game's white outline when tapped. */
    const draw = (img: RgbaImage, parts: [number, number, number, number][], tapped: boolean) => {
      const fill = (grow: number, colour: number) => {
        for (const [x0, y0, x1, y1] of parts) {
          for (let y = Math.round(g.y + y0 * g.pitch) - grow; y < g.y + y1 * g.pitch + grow; y++) {
            for (let x = Math.round(g.x + x0 * g.pitch) - grow; x < g.x + x1 * g.pitch + grow; x++) img.data.set([colour, colour, colour, 255], (y * img.width + x) * 4);
          }
        }
      };
      if (tapped) fill(6, 255);
      fill(0, 110);
    };
    const upright: [number, number, number, number][] = [[3.1, 3.15, 4.8, 3.85], [3.4, 3.85, 3.6, 4.7]]; // D4 E4 / D5
    const lying: [number, number, number, number][] = [[0.15, 2.2, 0.85, 3.9], [0.85, 3.4, 1.7, 3.6]]; // A3 / A4 B4
    const shot = (n: number, tapped: 'upright' | 'lying' | null) => {
      const img: RgbaImage = { ...base, data: new Uint8ClampedArray(base.data) };
      draw(img, upright, tapped === 'upright');
      draw(img, lying, tapped === 'lying');
      const s = prepareShot(img, n, cfg);
      if (tapped) s.kind = 'card';
      return s;
    };
    const s = [shot(1, null), shot(2, 'upright'), shot(3, 'lying')];
    markTapped(s);
    expect(s.map((x) => x.tapped)).toEqual([undefined, ['D4', 'E4', 'D5'], ['A3', 'A4', 'B4']]);
    // Without the enemy bag's own screenshot, the two item screenshots are enough.
    const pair = [shot(1, 'upright'), shot(2, 'lying')];
    markTapped(pair);
    expect(pair.map((x) => x.tapped)).toEqual([['D4', 'E4', 'D5'], ['A3', 'A4', 'B4']]);
  });

  it('with nothing to compare, trusts only a clear outline', () => {
    const s = shots('ch66-card.jpg');
    markTapped(s);
    expect(s[0]!.tapped).toEqual(['B2']);
    const blank = shots('ch66-bag-tooltip.jpg');
    blank[0]!.kind = 'card'; // an enemy bag has no outline at all
    blank[0]!.crops = [];
    markTapped(blank);
    expect(blank[0]!.tapped).toEqual([]);
  });
});
