/** The three legendary skins the wiki has no picture for, cut from the owner's in-game screenshots (2026-12-12). */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';

const ROOT = join(__dirname, '..', '..');
const data = loadGameDataFromDir(join(ROOT, 'data')).data;

describe('skin pictures cut from in-game screenshots', () => {
  for (const id of ['raven_apostle_of_death', 'rose_eternal_red_moon', 'trixie_dream_eater']) {
    it(`${id} has its own see-through PNG`, () => {
      const skin = data.skins.get(id)!;
      expect(skin.icon).toBe(`images/skins/${id}.png`);
      const file = join(ROOT, 'data', skin.icon!);
      expect(existsSync(file)).toBe(true);
      const png = readFileSync(file);
      expect(png.subarray(1, 4).toString()).toBe('PNG');
      // Colour type 6 = RGBA: the background is transparent, like the other skin pictures.
      expect(png[25]).toBe(6);
      // Native pixel-art size, like the wiki's (about 70–100 px), not an upscaled screenshot.
      const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
      expect(Math.max(w, h)).toBeLessThan(120);
    });
  }
});

/** Artifacts and relics, cut from the owner's in-game ARTIFACT screens (2026-12-12). */
describe('artifact and relic pictures', () => {
  const pics: [string, string | undefined][] = [
    ...[...data.gear.values()].filter((g) => g.artifact).map((g) => [g.artifact!.name, g.artifact!.icon] as [string, string | undefined]),
    ...[...data.relics.values()].map((r) => [r.name, r.icon] as [string, string | undefined]),
  ];
  /** Added from the official notes; waiting for the owner's in-game screenshot. */
  const NO_PICTURE_YET = ["Banshee's Hairpin"];
  it('there are 6 artifacts and 6 relics, all with a picture except the ones waiting for it', () => {
    expect(pics).toHaveLength(12);
    expect(pics.filter(([, icon]) => !icon).map(([name]) => name)).toEqual(NO_PICTURE_YET);
  });
  for (const [name, icon] of pics.filter(([n]) => !NO_PICTURE_YET.includes(n))) {
    it(`${name} has its own see-through PNG at the game's pixel size`, () => {
      expect(icon).toMatch(/^images\/(artifacts|relics)\/[a-z_]+\.png$/);
      const png = readFileSync(join(ROOT, 'data', icon!));
      expect(png[25]).toBe(6);
      expect(Math.max(png.readUInt32BE(16), png.readUInt32BE(20))).toBeLessThanOrEqual(32);
    });
  }
  it('the UI bundles them', () => {
    const assets = readFileSync(join(ROOT, 'src/ui/assets.ts'), 'utf8');
    expect(assets).toContain("'../../data/images/artifacts/*.png'");
    expect(assets).toContain("'../../data/images/relics/*.png'");
  });
});
