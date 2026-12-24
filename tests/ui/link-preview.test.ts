import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The link preview (Discord and other sites) needs an absolute image URL and a file Vite copies to the site root.
const root = join(__dirname, '..', '..');
const html = readFileSync(join(root, 'src/ui/index.html'), 'utf8');
const SITE = 'https://og-hero-sim.github.io/og-simulator/';

function meta(attr: 'property' | 'name', key: string): string | undefined {
  return html.match(new RegExp(`<meta ${attr}="${key}" content="([^"]*)"`))?.[1];
}

describe('link preview tags', () => {
  it('points og:image and twitter:image at the shipped file by absolute URL', () => {
    expect(meta('property', 'og:image')).toBe(`${SITE}og-image.png`);
    expect(meta('name', 'twitter:image')).toBe(`${SITE}og-image.png`);
    expect(meta('name', 'twitter:card')).toBe('summary_large_image');
    expect(meta('property', 'og:url')).toBe(SITE);
  });

  it('ships a 1200x630 PNG in the public folder', () => {
    const png = readFileSync(join(root, 'src/ui/public/og-image.png'));
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect(meta('property', 'og:image:width')).toBe('1200');
    expect(meta('property', 'og:image:height')).toBe('630');
  });
});
