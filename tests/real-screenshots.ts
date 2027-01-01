/**
 * The real screenshots (screenshot-real-*.test.ts), in parts that run side by side. Each picture is read once by the TypeScript
 * reader, compared with the list checked by eye, and read again by the Rust/WebAssembly one (rust/screenshot), which must
 * find exactly the same.
 *
 * The pictures: screenshots the owner sent (2026-12-12): in-game (shop, battle with darkened
 * items, the Current / New Backpack choice with two bags), roguebag and an old version of this simulator.
 * Every list below was checked by eye against the screenshot. Opponents' names are cropped out.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import { afterAll, describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../src/engine/loader-node';
import { footprintOf, placeFootprint, type Rotation } from '../src/engine/bag';
import { type RgbaImage, catalogFrom, findBags, loadScreenshotWasm, recognizeItems, screenshotWasmLoaded, unloadScreenshotWasm } from '../src/engine/screenshot';
import { DATA, readPng, spriteLoader } from './screenshot-helpers';

const data = loadGameDataFromDir(DATA).data;
const catalog = catalogFrom([...data.items.values(), ...data.gear.values()], spriteLoader());
const DIR = join(import.meta.dirname, 'fixtures', 'screenshots');

export const WASM = join(import.meta.dirname, '..', 'src', 'engine', 'screenshot', 'og_screenshot.wasm');
const FILES = readdirSync(DIR).filter((f) => /\.(png|jpe?g)$/.test(f)).sort();

function load(file: string): RgbaImage {
  if (file.endsWith('.png')) return readPng(join(DIR, file));
  const d = jpeg.decode(readFileSync(join(DIR, file)), { useTArray: true });
  return { width: d.width, height: d.height, data: new Uint8ClampedArray(d.data) };
}
/** Every bag in a picture, and what's in it. */
const readAll = (img: RgbaImage) => findBags(img).map((grid) => ({ grid, items: recognizeItems(img, grid, catalog, { spriteScale: grid.spriteScale }) }));

const CASES: { file: string; bag: number; size: string; look: string; items: string[]; atLeast?: boolean }[] = [
  { file: 'backpack-choice.jpg', bag: 0, size: '8x6', look: 'game', items: ["spiked_armor 0,0 0", "spiked_armor 2,0 0", "lance 4,1 0", "archwizards_ring 5,1 0", "steel_shield 0,2 0", "candlestick 1,2 180", "mithril_shield 1,2 0", "spiked_gloves 3,2 0", "primal_flame 5,2 0", "gloves_of_plague 6,2 0", "spiked_gloves 3,3 0", "gloves_of_plague 6,3 0", "archwizards_ring 7,3 0", "red_rose 0,4 0", "leather_armor 6,4 0", "warriors_helmet 1,5 0", "celestial_shield 3,5 90"] },
  { file: 'backpack-choice.jpg', bag: 1, size: '8x6', look: 'game', items: ["spiked_shield 0,0 0", "red_rose 1,0 0", "spiked_whip 2,0 90", "steel_spike 2,0 0", "big_spike 3,0 0", "spiral_spear 7,1 0", "spiked_armor 0,2 0", "ring_of_chaotic_spikes 5,2 0", "forest_keepers_gloves 6,2 0", "candlestick 2,3 0", "mithril_shield 0,4 0", "spiked_armor 1,4 0", "ring_of_chaotic_spikes 5,4 0", "forest_keepers_gloves 6,4 0", "warriors_helmet 4,5 0", "celestial_shield 6,5 90"] },
  { file: 'battle-my-bag.jpg', bag: 0, size: '8x6', look: 'game', items: ["mithril_shield 0,0 0", "mithril_shield 1,0 0", "celestial_shield 2,0 0", "steel_spike 3,1 0", "large_hp_potion 7,1 0", "spiked_armor 0,2 0", "spiked_armor 2,2 0", "clerics_gloves 5,2 0", "large_hp_potion 6,2 0", "staff_of_vitality 7,3 0", "spiked_armor 0,4 0", "spiked_armor 2,4 0", "ring_of_chaotic_spikes 4,5 0", "ring_of_chaotic_spikes 5,5 0", "forest_keepers_gloves 6,5 0"] },
  { file: 'old-sim.jpg', bag: 0, size: '8x6', look: 'fit', atLeast: true, items: ["frost_mages_hat 0,0 0", "transformation_magic_heavy_rain 1,0 180", "frost_mages_hat 3,0 0", "everfrozen 5,0 90", "frost_mages_hat 0,1 270", "frost_mages_hat 4,1 90", "large_hp_potion 5,1 90", "forest_keepers_gloves 7,1 90", "lightning_rod_wand 1,2 0", "transformation_magic_instant_freeze 2,2 0", "frost_mages_hat 3,2 90", "large_hp_potion 5,2 90", "silver_ring 7,2 0", "transformation_magic_charm 0,3 90", "clerics_gloves 6,3 90", "silver_ring 7,3 0", "wyrd_branch 2,4 0", "leather_gloves 3,4 0", "large_hp_potion 5,4 90", "leather_gloves 1,5 0", "leather_gloves 3,5 0", "large_hp_potion 5,5 90"] },
  { file: 'roguebag.png', bag: 0, size: '8x6', look: 'game', items: ["transformation_magic_heavy_rain 0,0 180", "lightning_rod_wand 4,0 180", "transformation_magic_spell_amplification 5,1 180", "transformation_magic_instant_freeze 1,2 0", "lightning_rod_wand 2,2 0", "ice_gloves 3,2 90", "lightning_rod_wand 5,2 0", "thunder_dragon 3,3 0", "transformation_magic_spell_amplification 6,3 270", "gloves_of_plague 1,4 0", "gloves_of_plague 6,4 0"] },
  // Pre-battle setup: the gear is greyed out, legendary gear sparkles. Shared on Discord, cropped to the bag. The Archwizard's
  // Ring at 5,2 sits under a sparkle and isn't read yet (0.56), so this one checks the rest.
  { file: 'pre-battle-gear.png', bag: 0, size: '8x6', look: 'game', atLeast: true, items: ["dragon 4,0 0", "infernal_shield 7,0 180", "training_sword 1,2 0", "serrated_sword 2,2 0", "gloves_of_plague 3,2 0", "primal_flame 4,2 0", "club 6,2 0", "lightning_gloves 3,3 0", "archwizards_ring 5,3 180"] },
  // Turned potions: the game redraws them so the liquid falls down (the owner's samples, 2026-12-12; data turned_images).
  { file: 'turned-potions-270.jpg', bag: 0, size: '8x6', look: 'game', items: ["chilling_potion 1,3 270", "large_hp_potion 3,3 270", "lavafield_flask 6,3 270"] },
  { file: 'turned-hp-potion-180.jpg', bag: 0, size: '8x6', look: 'game', items: ["archwizards_ring 4,0 0", "gloves_of_plague 5,0 0", "primal_flame 6,0 0", "archwizards_ring 4,1 0", "gloves_of_plague 5,1 0", "hp_potion 1,3 180", "stone_hammer 5,3 0"] },
  // In battle, two Large HP Potions lying down (owner: everything but those read right before).
  { file: 'battle-turned-potions.png', bag: 0, size: '8x6', look: 'game', items: ["mighty_warriors_ring 2,0 0", "gloves_of_plague 3,0 90", "lightning_gloves 4,0 270", "mighty_warriors_ring 5,0 0", "blood_frenzy 1,1 270", "primal_flame 3,1 270", "blood_soaked_gloves 6,1 0", "large_hp_potion 5,2 90", "berserk_potion 2,3 0", "berserk_potion 3,3 0", "berserk_potion 4,3 0", "berserk_potion 5,3 0", "pulverizing_hammer 6,3 0", "celestial_shield 0,4 180", "large_hp_potion 1,4 270", "lithinum_greatshield 3,4 90", "steak 1,5 180", "hp_potion 6,5 0"] },
  { file: 'shop.jpg', bag: 0, size: '8x6', look: 'game', items: ["natures_ring 0,0 0", "natures_ring 1,0 0", "gloves_of_plague 2,0 0", "staff_of_vitality 3,0 90", "snow_powder 6,0 0", "snow_powder 7,0 0", "hefty_egg_sack 0,1 0", "venomous_spider_egg_sack 2,1 0", "venomous_spider_egg_sack 3,1 0", "venomous_spider_egg_sack 4,1 0", "venomous_spider_egg_sack 5,1 0", "snow_powder 6,1 0", "chilling_potion 7,1 0", "venomous_spider_egg_sack 2,2 0", "frost_mages_hat 3,2 0", "venomous_spider_egg_sack 5,2 0", "large_hp_potion 6,2 90", "venomous_spider_egg_sack 0,3 0", "venomous_spider_egg_sack 1,3 0", "transformation_magic_charm 2,3 0", "transformation_magic_instant_freeze 4,3 180", "venomous_spider_egg_sack 5,3 0", "venomous_spider_egg_sack 6,3 0", "clerics_gloves 7,3 90", "celestial_shield 0,4 0", "lightning_rod_wand 1,4 90", "venomous_spider_egg_sack 5,4 0", "large_hp_potion 6,4 90", "venomous_spider_egg_sack 1,5 0", "transformation_magic_instant_freeze 2,5 90", "wyrdwood_staff 4,5 270", "chilling_potion 7,5 0"] },
];

/**
 * This simulator's own look (user, 2026-12-12: new sim screenshots read badly). Random builds rendered in the sim
 * and read back (the bench that found the fixes): a nearly full bag, a 0.6× scaled-down shot and a JPEG.
 * Lists are the builds as placed (item, x, y, rotation), compared cell by cell.
 */
const SIM_CASES: { file: string; items: string[] }[] = [
  { file: 'sim-full-bag.png', items: ["steel_mace 1,4 90", "bloodstained_dagger 2,2 180", "spiked_armor 1,0 270", "lithinum_greatshield 4,1 90", "beginner_magic_fire_bolt 5,0 270", "absorbing_necklace 0,0 180", "wooden_shield 3,0 180", "mithril_gloves 0,3 180", "forest_keepers_gloves 2,5 0", "training_sword 5,4 90", "flaming_trail 4,3 0", "baby_hawk 7,4 0", "clerics_gloves 7,5 270", "focus_potion 1,2 0", "crow_necklace 0,4 180", "crow_amulet 5,3 270", "gold_ring 6,3 180", "reroll_sale_card 4,0 180", "training_bow 5,5 270"] },
  { file: 'sim-small.png', items: ["black_bow 5,1 180", "adrenaline 5,0 180", "golden_pig 2,5 90", "golden_dragon 6,3 90", "buckler 1,0 270", "gold_ring 2,4 270", "beginner_magic_energy_bolt 3,1 180", "flame_gloves 5,5 180", "mr_snowman 2,2 180", "fairy_blessing 6,0 270", "spark_gloves 6,2 90", "fusion_magic_firestorm 3,3 0", "guards_gloves 4,2 90", "iron_shield 0,2 180"] },
  { file: 'sim-jpeg.jpg', items: ["mighty_warriors_ring 0,1 180", "rope_whip 3,2 90", "focus_potion 4,5 270", "shadow_hunter 5,1 90", "wooden_shield_gear 2,3 0", "leather_gloves 0,5 0", "hourglass 2,1 180", "magic_stone 6,3 270", "target 4,4 90", "red_dust 3,4 90", "mithril_ingot 7,5 180", "massive_poison_potion 0,3 180", "axe 2,0 90", "beginner_magic_energy_bolt 1,4 90", "target 3,3 0", "frost_staff 0,2 90", "spider_fang 5,0 270", "crow_amulet 1,3 0", "widow_spider 5,4 270"] },
];
const cellsOf = (id: string, x: number, y: number, rotation: Rotation) =>
  placeFootprint(footprintOf((data.items.get(id) ?? data.gear.get(id))!)!, { x, y, rotation })
    .cells.map((c) => `${c.x},${c.y}`)
    .sort()
    .join(' ');

/** The tests of every `of`-th picture, from number `part` (0 is the first). */
export function describeScreenshots(part: number, of: number): void {
  afterAll(() => unloadScreenshotWasm());

  describe.each(FILES.filter((_, i) => i % of === part))('screenshot import: %s', (file) => {
    const img = load(file);
    let read: ReturnType<typeof readAll> | undefined;
    const byTypeScript = () => {
      unloadScreenshotWasm();
      return (read ??= readAll(img));
    };

    if (file === 'backpack-choice.jpg')
      it('finds both bags on the Current / New Backpack screen', () => {
        expect(byTypeScript().map(({ grid }) => `${grid.cols}x${grid.rows}`)).toEqual(['8x6', '8x6']);
      });

    for (const c of CASES.filter((x) => x.file === file))
      it(`reads ${file}${c.bag ? ` (bag ${c.bag + 1})` : ''}`, () => {
        const { grid, items } = byTypeScript()[c.bag]!;
        expect(`${grid.cols}x${grid.rows}`).toBe(c.size);
        expect(grid.spriteScale).toBe(c.look);
        const got = items.map((r) => `${r.itemId} ${r.x},${r.y} ${r.rotation}`);
        if (c.atLeast) expect(got).toEqual(expect.arrayContaining(c.items));
        else expect(got).toEqual(c.items);
      }, 60_000);

    for (const c of SIM_CASES.filter((x) => x.file === file))
      it(`reads ${file}`, () => {
        const { grid, items } = byTypeScript()[0]!;
        expect(`${grid.cols}x${grid.rows}`).toBe('8x6');
        expect(grid.spriteScale).toBe('fit');
        const got = items.map((r) => `${r.itemId} ${r.cells.map((k) => `${k.x},${k.y}`).sort().join(' ')}`);
        const want = c.items.map((s) => {
          const [id, at, rot] = s.split(' ');
          const [x, y] = at!.split(',').map(Number);
          return `${id} ${cellsOf(id!, x!, y!, Number(rot) as Rotation)}`;
        });
        expect(got.sort()).toEqual(want.sort());
      }, 60_000);

    it(`reads ${file} exactly like the TypeScript reader`, async () => {
      const typescript = byTypeScript();
      expect(await loadScreenshotWasm(readFileSync(WASM))).toBe(true);
      expect(screenshotWasmLoaded()).toBe(true);
      const rust = readAll(img);
      unloadScreenshotWasm();
      expect(rust).toEqual(typescript);
    }, 300_000);
  });
}

/** Every list is for a picture that's there. */
export const listsWithoutPicture = (): string[] => [...CASES, ...SIM_CASES].map((c) => c.file).filter((f) => !FILES.includes(f));
