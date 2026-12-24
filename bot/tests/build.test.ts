import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { decodeMonsterCode } from '../../src/engine/saves/monsterCode';
import { buildMonster, fitShape, matchItem, monsterLink, parseCell, shownNumber } from '../src/build';
import type { Reading } from '../src/extract';

const data = loadGameDataFromDir('data').data;
const opts = { site: 'https://example.test/og-sim/', label: '66-1', junk: 0 };

const frostfang: Reading = {
  chapter: 66,
  wave: 1,
  wave_total: 12,
  chapter_name: 'Pitch-Black Crossroads',
  monsters: [
    {
      name: 'Young Frostfang',
      hp: '45.84M',
      power: '5.14M',
      screenshots: [2, 3, 9],
      traits: [{ name: null, tooltip: 'The enemy inflicts Freeze on the Hero.' }, { name: null, tooltip: null }],
      bag: [
        { item: 'Suspicious Claw', cells: ['B2'] },
        { item: 'Resonance Ring', cells: ['C2'] },
        { item: 'Snowball', cells: ['D2'] },
        { item: 'Snowball', cells: ['B3'] },
        { item: 'Suspicious Claw', cells: ['D3'] },
      ],
    },
  ],
  items: [
    { name: 'Snowball', screenshot: 6, rarity: 'Uncommon', damage: '85.4K', cooldown: 1.7, accuracy: 85, crit_chance: null, hits: null, block: null, uses_per_battle: 2, tags: ['Weapon'], effect_text: 'On Hit: Inflict 7 Freeze', unclear: null },
    { name: 'Suspicious Claw', screenshot: 4, rarity: 'Common', damage: '50K', cooldown: 1.2, accuracy: 90, crit_chance: null, hits: null, block: null, uses_per_battle: null, tags: ['Weapon'], effect_text: null, unclear: null },
  ],
  problems: [],
};

describe('building a monster from a reading', () => {
  it('reads shown numbers and cell names', () => {
    expect(shownNumber('45.84M')).toBe(45_840_000);
    expect(shownNumber('85.4K')).toBe(85_400);
    expect(shownNumber(null)).toBeUndefined();
    expect(shownNumber('??')).toBeUndefined();
    expect(parseCell('B3')).toEqual({ x: 1, y: 2 });
    expect(parseCell('G1')).toBeNull();
  });

  it('turns an item shape to fit the cells read', () => {
    expect(fitShape([{ x: 0, y: 0 }, { x: 0, y: 1 }], [{ x: 2, y: 3 }, { x: 3, y: 3 }])).toMatchObject({ x: 2, y: 3 });
    expect(fitShape([{ x: 0, y: 0 }], [{ x: 2, y: 3 }, { x: 3, y: 3 }])).toBeNull();
  });

  it('makes a code that loads back: enemy versions keep the card numbers', () => {
    const b = buildMonster(data, frostfang, 0, opts);
    const back = decodeMonsterCode(b.code).monster;
    expect(back.name).toBe('Young Frostfang');
    expect(back.hp).toBe(45_840_000);
    expect(back.combat_power).toBe(5_140_000);
    expect(back.placements).toHaveLength(5);
    const snow = back.custom_items.find((c) => c.name === 'Snowball')!;
    expect(snow.based_on).toBe('snowball');
    expect(snow.damage).toBe(85_400);
    expect(snow.cooldown).toBe(1.7);
    expect(snow.extra).toEqual({ uses_per_battle: 2 });
    expect(back.notes).toMatch(/66-1/);
    // No card for Resonance Ring: the submitter is asked for it.
    expect(b.problems.join(' ')).toMatch(/screenshot of Resonance Ring/);
    expect(b.link.startsWith('https://example.test/og-sim/#monster=M')).toBe(true);
  });

  it('junk: only the count, placed in random free cells (the same each time); junk read from the bag is ignored', () => {
    const r: Reading = { ...frostfang, monsters: [{ ...frostfang.monsters[0]!, bag: [...frostfang.monsters[0]!.bag, { item: 'Junk', cells: ['A1'] }] }] };
    const b = buildMonster(data, r, 0, { ...opts, junk: 3 });
    const junk = b.monster.placements.filter((p) => p.item.kind === 'game' && p.item.id === 'junk');
    expect(junk).toHaveLength(3);
    const taken = b.monster.placements.filter((p) => p.item.kind !== 'game').flatMap((p) => p.cells);
    expect(junk.every((j) => j.cells.length === 1 && !taken.includes(j.cells[0]!))).toBe(true);
    expect(new Set(junk.map((j) => j.cells[0])).size).toBe(3);
    expect(junk.map((j) => j.cells[0])).not.toEqual([0, 1, 2]); // random, not the first free cells
    expect(buildMonster(data, r, 0, { ...opts, junk: 3 }).code).toBe(b.code);
    expect(b.problems.join(' ')).not.toMatch(/junk/i);
    expect(buildMonster(data, r, 0, { ...opts, junk: null }).monster.placements.some((p) => p.item.kind === 'game')).toBe(false);
  });

  it('flags a near-miss item name for the owner instead of fixing it', () => {
    expect(matchItem(data, 'Snowbal')).toEqual({ id: null, nearly: 'Snowball' });
    expect(matchItem(data, 'snowball')).toEqual({ id: 'snowball' });
  });

  it('asks for the name and HP when they are missing; a boss wave makes it a boss', () => {
    const r: Reading = { ...frostfang, monsters: [{ ...frostfang.monsters[0]!, name: '', hp: null }] };
    const b = buildMonster(data, r, 0, { ...opts, grade: 'boss' });
    expect(b.problems.join(' ')).toMatch(/monster name/);
    expect(b.problems.join(' ')).toMatch(/HP/);
    expect(b.monster.grade).toBe('boss');
  });

  it('flags confusing item text for the owner, but never compares enemy items with player items', () => {
    const b = buildMonster(data, frostfang, 0, opts);
    // Enemy items are new by nature (owner): no "differs from the simulator" or "maybe you meant" flags.
    expect(b.flags.join(' ')).not.toMatch(/differs from the simulator|is not a game item name/);
    const typo: Reading = { ...frostfang, monsters: frostfang.monsters.map((m) => ({ ...m, bag: [...m.bag, { item: 'Beast Trap', cells: ['F5'] }] })) };
    expect(buildMonster(data, typo, 0, opts).flags.join(' ')).not.toMatch(/Beast Trap/);
    // The enemy Snowball is built from its screenshot, not from the player's Snowball.
    const snow = decodeMonsterCode(b.code).monster.custom_items.find((c) => c.name === 'Snowball')!;
    expect(snow).toMatchObject({ based_on: 'snowball', effect_text: 'On Hit: Inflict 7 Freeze' });
    const r: Reading = { ...frostfang, items: frostfang.items.map((it) => (it.name === 'Suspicious Claw' ? { ...it, effect_text: 'When hit by , gain 3 Rage', unclear: 'An icon replaces a word after "hit by".' } : it)) };
    expect(buildMonster(data, r, 0, opts).flags.join(' ')).toMatch(/Unclear text on Suspicious Claw: "When hit by , gain 3 Rage" \(An icon replaces a word/);
    // Flags are for the owner, not the player.
    expect(buildMonster(data, r, 0, opts).problems.join(' ')).not.toMatch(/Unclear/);
  });

  it('escapes characters Discord would cut out of a link', () => {
    expect(monsterLink('https://x.test/a/', "M(a)'!")).toBe('https://x.test/a/#monster=M%28a%29%27%21');
  });
});
