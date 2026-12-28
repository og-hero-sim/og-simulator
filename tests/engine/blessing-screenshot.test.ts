/** Blessings read from screenshots (Discord suggestion; the owner's 26 samples, 2026-12-24, here at half size). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { type RgbaImage, crop, fillRect, matchBlessingShot, readBlessingShot, resampleArea, rollOf, splitBlessingText } from '../../src/engine/screenshot';
import { blit, createImage } from '../../src/engine/screenshot/image';

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const picture = (name: string): RgbaImage => {
  const d = jpeg.decode(readFileSync(join(__dirname, '..', 'fixtures', 'screenshots', 'blessings', `${name}.jpg`)), { useTArray: true });
  return { width: d.width, height: d.height, data: new Uint8ClampedArray(d.data) };
};
const read = (img: RgbaImage, heroId?: string) => {
  const m = matchBlessingShot(readBlessingShot(img), data, heroId);
  return { hero: m.hero?.id ?? null, rows: m.rows.map((r) => (r.blessing ? `${r.blessing.id} ${r.blessing.rarity} ${r.blessing.value}${r.blessing.sure ? '' : ' ?'}` : `nothing: ${r.row.text}`)) };
};

/** Read off the screenshots by eye. */
const EXPECTED: [file: string, hero: string, rows: string[]][] = [
  ['mage', 'mage', ['crit_dmg rare 6.97', 'burn_dmg uncommon 3.95', 'item_haste common 1.57', 'healing_power_enhance common 1.65', 'item_haste uncommon 2.18']],
  ['ice-mage', 'ice_mage', ['ice_mage_snowball_fight mythic 50', 'spike_dmg rare 5.63', 'healing_power_enhance uncommon 2.71', 'spike_dmg rare 6.28', 'crit_dmg uncommon 5.79']],
  ['fire-mage', 'fire_mage', ['attack_dmg epic 7.65', 'healing_power_enhance common 1.04', 'all_dmg common 1.35', 'fire_mage_short_term_memory mythic 50', 'all_dmg common 1.01']],
  ['meow-mage', 'meow_mage', ['meow_mage_item_haste mythic 30', 'item_haste epic 5.28', 'item_haste legendary 9.15', 'item_haste epic 7', 'meow_mage_meow mythic 0.2']],
  ['trixie', 'trixie', ['item_haste legendary 9.72', 'trixie_consider_this_yours mythic 20', 'item_haste mythic 13.16', 'item_haste mythic 10.86', 'block_gain mythic 10.14']],
  ['spark', 'spark', ['all_dmg mythic 19.78', 'item_haste mythic 14.25', 'creature_weapon_dmg epic 10.13', 'burn_dmg epic 9.91', 'burn_dmg epic 8']],
  ['cecilia', 'cecilia', ['crit_dmg common 2.54', 'spike_dmg epic 8.8', 'dmg_against_stunned_enemies uncommon 3.3', 'vamp_recovery_amount uncommon 3.64', 'cecilia_instant_casting mythic -2']],
  ['archer', 'archer', ['crit_dmg rare 8.7', 'crit_dmg uncommon 3.35', 'attack_dmg common 2.37', 'crit_dmg common 2.84', 'crit_dmg common 2.59']],
  ['sniper', 'sniper', ['crit_dmg legendary 19.91', 'spike_dmg epic 8.96', 'poison_dmg uncommon 3.19', 'all_dmg common 1.48', 'poison_dmg rare 5.91']],
  ['venom', 'venom', ['spike_dmg mythic 23.94', 'crit_dmg common 2.18', 'item_haste common 1.04', 'rock_trap_weapon_dmg epic 11.3', 'venom_poison_coating mythic 2']],
  ['venom-2', 'venom', ['crit_dmg common 2.04', 'burn_dmg rare 6.09', 'crit_dmg uncommon 3.29', 'vamp_recovery_amount rare 4.17', 'hp common 1.84']],
  ['acrobat', 'acrobat', ['acrobat_agile_movement mythic 20', 'attack_dmg uncommon 3.2', 'hp uncommon 2.75', 'acrobat_evasion mythic 15', 'healing_power_enhance common 1.25']],
  ['lua', 'lua', ['attack_dmg mythic 22', 'crit_dmg mythic 29.12', 'crit_dmg legendary 21.1', 'all_dmg legendary 14.86', 'all_dmg epic 7.35']],
  ['talin', 'talin', ['talin_crit_dmg epic 20', 'crit_dmg rare 7.76', 'block_gain uncommon 2.37', 'burn_dmg mythic 24.57', 'talin_pursuit mythic 10']],
  ['raven', 'raven', ['poison_dmg uncommon 3.74', 'all_dmg rare 4.27', 'raven_evasion mythic 15', 'spike_dmg uncommon 3.34', 'item_haste uncommon 2.51']],
  ['raven-2', 'raven', ['all_dmg epic 9.06', 'burn_dmg uncommon 4.72', 'raven_evasion mythic 15', 'hp uncommon 2.91', 'item_haste mythic 14.09']],
  ['erwen', 'erwen', ['crit_dmg epic 12.51', 'crit_dmg rare 8.67', 'crit_dmg uncommon 4.56', 'creature_weapon_dmg uncommon 3.09', 'erwen_spirit_gain mythic 50']],
  ['fighter', 'fighter', ['item_haste rare 4.42', 'item_haste epic 6.21', 'healing_power_enhance common 1.16', 'healing_power_enhance uncommon 2.67', 'item_haste legendary 9.96']],
  ['barbarian', 'barbarian', ['burn_dmg rare 6.04', 'healing_power_enhance uncommon 2.23', 'crit_dmg common 2.39', 'healing_power_enhance common 1.77', 'item_haste rare 4.71']],
  ['bjorn', 'bjorn', ['item_haste epic 5.98', 'sword_weapon_dmg epic 9.81', 'bjorn_flesh_burst mythic 100', 'spike_dmg uncommon 3.49', 'attack_dmg legendary 16.84']],
  ['rose', 'rose', ['rose_parting_rose mythic -4', 'item_haste epic 6.51', 'item_haste epic 6.78', 'healing_power_enhance mythic 14.98', 'item_haste legendary 9.91']],
  ['rebecca', 'rebecca', ['burn_dmg uncommon 3.06', 'creature_weapon_dmg rare 6.12', 'block_gain epic 5.46', 'hp rare 3.48', 'rebecca_courage_to_protect_all mythic 20']],
  ['spearman', 'spearman', ['burn_dmg uncommon 4.33', 'creature_weapon_dmg uncommon 4.28', 'poison_dmg epic 8.77', 'hp epic 6.26', 'attack_dmg common 2.78']],
];

describe('blessings from a screenshot', () => {
  it.each(EXPECTED)('reads %s', (file, hero, rows) => {
    expect(read(picture(file))).toEqual({ hero, rows });
  });

  it.each(['archer-empty', 'rebecca-empty', 'kai-empty'])('finds nothing on %s (five free slots)', (file) => {
    expect(readBlessingShot(picture(file)).rows).toEqual([]);
  });

  it('reads the same picture at full size, small, and inside a bigger one', () => {
    const [, hero, rows] = EXPECTED.find(([f]) => f === 'rose')!;
    const full = picture('rose-full');
    expect(read(full)).toEqual({ hero, rows });
    expect(read(resampleArea(full, 0, 0, 1080, 2340, 432, 936))).toEqual({ hero, rows });
    const desktop = createImage(1920, 1080);
    fillRect(desktop, 0, 0, 1920, 1080, [32, 32, 36]);
    blit(desktop, resampleArea(full, 0, 0, 1080, 2340, 498, 1080), 700, 0);
    expect(read(desktop)).toEqual({ hero, rows });
  });

  // A player's profile in the Arena (Discord suggestion, 2026-12-27): wider boxes, no locks, and the page scrolls.
  const ARENA = ['raven_evasion mythic 15', 'healing_power_enhance mythic 12.06', 'raven_outlaw_tactics mythic 2', 'bow_weapon_dmg legendary 15.07', 'hp mythic 14.63'];
  it('reads a profile in the Arena, hero included', () => {
    expect(read(picture('arena-raven'))).toEqual({ hero: 'raven', rows: ARENA });
  });

  it.each([0, 25, 50, 75, 100, 125, 150, 175])('the Arena profile scrolled by %i: every whole box is read, and none is read wrong', (by) => {
    const page = picture('arena-raven');
    const seen = crop(page, 0, 0, 540, 1170);
    // What's between the header and the bottom bar moves up under the header.
    blit(seen, crop(page, 30, 595 + by, 480, 412 - by), 30, 595);
    fillRect(seen, 52, 595 + 412 - by, 440, by, [24, 16, 30]);
    const { rows } = read(seen, 'raven');
    const whole = ARENA.filter((_, i) => 620.5 + i * 87 - 25 - by > 595);
    expect(rows).toEqual(expect.arrayContaining(whole));
    for (const r of rows) if (!ARENA.includes(r)) expect(r).toMatch(/^nothing|\?$/);
  });

  it('cropped to the boxes: the hero comes from a skill, or is the one it is read for', () => {
    const boxes = (f: string) => crop(picture(f), 20, 550, 505, 440);
    expect(read(boxes('trixie'), 'kai').hero).toBe('trixie');
    // Evasion is Acrobat's and Raven's.
    expect(read(boxes('raven'), 'raven')).toMatchObject({ hero: null, rows: expect.arrayContaining(['raven_evasion mythic 15']) });
    expect(read(boxes('raven'), 'acrobat').rows).toContain('acrobat_evasion mythic 15');
  });
});

describe('checking what was read', () => {
  const bands = data.config!.blessings.roll_percent;
  const crit = data.blessings.get('crit_dmg')!;

  it('splits the text, and mends digits the reader takes for letters', () => {
    expect(splitBlessingText('Crit DMG +I9.9l%')).toMatchObject({ value: 19.91, unique: false });
    expect(splitBlessingText('[Instant Casting] Base Cooldown -2 sec (Unique)')).toMatchObject({ value: -2, unique: true });
  });

  it('takes the value from the percentage when they disagree, and says it is not sure', () => {
    expect(rollOf(crit, bands, 23.23, 6.97)).toEqual({ rarity: 'rare', value: 6.97, sure: true });
    expect(rollOf(crit, bands, 23.23, 6.91)).toEqual({ rarity: 'rare', value: 6.97, sure: false });
    expect(rollOf(crit, bands, null, 6.97)).toEqual({ rarity: 'rare', value: 6.97, sure: false });
    expect(rollOf(crit, bands, null, null)).toBeNull();
  });

  it('leaves out a blessing it does not know', () => {
    const shot = readBlessingShot(picture('lua'));
    shot.rows[1]!.text = 'Dragon Friendship +12%';
    expect(matchBlessingShot(shot, data).rows.map((r) => r.blessing?.id ?? null)).toEqual(['attack_dmg', null, 'crit_dmg', 'all_dmg', 'all_dmg']);
  });
});
