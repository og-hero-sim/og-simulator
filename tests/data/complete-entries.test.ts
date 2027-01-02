/**
 * A new game update's data goes in whole (owner, 2027-01-01: updates "flawlessly"). Each half-done entry here was once found by
 * the owner instead: no picture, no cells, an exclusive only one side knows about, an effect that is text only.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';

const DATA = join(__dirname, '..', '..', 'data');
const d = loadGameDataFromDir(DATA).data;

/** Entries without a picture of their own. Only take names off: a new one needs its picture. */
const NO_PICTURE = new Set([
  'junk', // the monsters' filler, drawn as a plain tile
  ...['rose_summer', 'darkan_summer', 'talin_summer', 'trixie_summer'], // never released
  ...['frostbite', 'divine_grace', 'charge', 'scream', 'wish', 'bleed'],
  ...['practice_target', 'target_dummy'],
]);
type Pictured = { id: string; image?: string; icon?: string };
const KINDS: [string, Iterable<unknown>][] = [
  ['item', d.items.values()],
  ['gear', d.gear.values()],
  ['hero', d.heroes.values()],
  ['skill', d.skills.values()],
  ['pet', d.pets.values()],
  ['aura', d.auras.values()],
  ['skin', d.skins.values()],
  ['relic', d.relics.values()],
  ['status', d.statuses.values()],
  ['enemy', d.enemies.values()],
];

describe('every entry in data/ is whole', () => {
  it.each(KINDS)('each %s has a picture, and the file is there', (_, entries) => {
    const wrong = ([...entries] as Pictured[]).flatMap((e) => {
      const files = [e.image, e.icon].filter((f): f is string => !!f);
      if (!files.length) return NO_PICTURE.has(e.id) ? [] : [`${e.id} has no picture`];
      return files.filter((f) => !['', 'assets', 'images'].some((dir) => existsSync(join(DATA, dir, f)))).map((f) => `${e.id}: ${f} isn't there`);
    });
    expect(wrong).toEqual([]);
  });
  it('each blessing has a picture that is there; only the ones about a hero\'s own skill use the hero\'s', () => {
    const all = [...d.blessings.values()];
    expect(all.filter((b) => b.icon && !existsSync(join(DATA, b.icon.startsWith('07_UI/') ? 'assets' : 'images', b.icon))).map((b) => b.id)).toEqual([]);
    expect(all.filter((b) => !b.icon && !b.hero).map((b) => b.id)).toEqual([]);
  });
  it('each item and gear piece has its cells and its words', () => {
    const things = [...d.items.values(), ...d.gear.values()];
    expect(things.filter((t) => !t.shape?.length).map((t) => t.id)).toEqual([]);
    expect([...d.items.values()].filter((t) => !t.effect_text.length && !t.stats && t.id !== 'junk').map((t) => t.id)).toEqual([]);
  });
  it('an exclusive is on its hero and on its item', () => {
    const fromHeroes = [...d.heroes.values()].flatMap((h) => h.exclusive_items.map((i) => `${h.id}: ${i.item}`)).sort();
    const fromItems = [...d.items.values()].filter((i) => i.hero_exclusive).map((i) => `${i.hero_exclusive}: ${i.id}`).sort();
    expect(fromHeroes).toEqual(fromItems);
  });
  it('whatever an item merges into is there', () => {
    const wrong = [...d.items.values()].flatMap((i) => (i.merges_into ?? []).filter((m) => !d.items.has(m)).map((m) => `${i.id} → ${m}`));
    expect(wrong).toEqual([]);
  });
});
