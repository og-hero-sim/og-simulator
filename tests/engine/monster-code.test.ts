import { describe, expect, it } from 'vitest';
import { decodeBuildCode, CODE_ALPHABET } from '../../src/engine/saves/buildCode';
import { CODE_TABLE } from '../../src/engine/saves/codeTable';
import {
  MONSTER_FORMAT_VERSION,
  type MonsterSubmission,
  bytesToText,
  cellName,
  coveredCells,
  crc32,
  decodeMonsterCode,
  emptyMonster,
  encodeMonsterCode,
  textToBytes,
  turnCells,
} from '../../src/engine/saves/monsterCode';
import { Rng } from '../../src/engine/rng';

const sample = (): MonsterSubmission => ({
  name: 'Goblin Minion',
  grade: 'normal',
  combat_power: 1_234_567,
  hp: 12_500_000,
  block: 0,
  notes: 'Chapter 3, stage 2 — seen twice',
  bag: { width: 6, height: 5 },
  custom_items: [
    {
      name: 'Rusty Club',
      rarity: 'uncommon',
      shape: [
        { x: 0, y: 0 },
        { x: 0, y: 1 },
      ],
      dots: [{ x: 1, y: 0 }],
      damage: 48_500,
      cooldown: 1.5,
      accuracy: 85,
      crit_chance: 5,
      hits: 2,
      tags: ['weapon', 'a_brand_new_tag'],
      effect_text: 'On Hit: inflict 2 Burn',
      effects: [{ trigger: 'on_hit', action: 'apply_status', target: 'enemy', status: 'burn', stacks: 2 }],
      based_on: 'club',
      extra: { some_future_stat: 3.25 },
    },
  ],
  placements: [
    { item: { kind: 'custom', index: 0 }, x: 0, y: 0, rotation: 0, cells: [0, 6] },
    { item: { kind: 'game', id: 'junk' }, x: 5, y: 4, rotation: 0, cells: [29] },
    { item: { kind: 'game', id: 'torch' }, x: 3, y: 2, rotation: 90, cells: [15, 16] },
  ],
});

describe('monster codes', () => {
  it('round-trips a whole monster, custom items, effects and placements', () => {
    const code = encodeMonsterCode(sample());
    expect(code[0]).toBe('M');
    expect([...code.slice(1)].every((c) => CODE_ALPHABET.includes(c))).toBe(true);
    const { monster, version, warnings } = decodeMonsterCode(code);
    expect(version).toBe(MONSTER_FORMAT_VERSION);
    expect(warnings).toEqual([]);
    expect(monster).toEqual(sample());
  });

  it('round-trips an empty monster and ignores whitespace in pasted codes', () => {
    const code = encodeMonsterCode(emptyMonster());
    expect(decodeMonsterCode(` ${code.slice(0, 3)}\n${code.slice(3)} `).monster).toEqual(emptyMonster());
  });

  it('has room for 10,000+ items: ids past the table and custom index 12,345', () => {
    const m = emptyMonster();
    m.custom_items = Array.from({ length: 12_346 }, (_, i) => ({ name: `i${i}`, shape: [{ x: 0, y: 0 }], dots: [], tags: [] }));
    m.placements = [{ item: { kind: 'custom', index: 12_345 }, x: 0, y: 0, rotation: 0, cells: [0] }];
    expect(decodeMonsterCode(encodeMonsterCode(m)).monster.placements[0]!.item).toEqual({ kind: 'custom', index: 12_345 });
  });

  it('writes known ids as table numbers and unknown ids in full', () => {
    const known = emptyMonster();
    known.placements = [{ item: { kind: 'game', id: CODE_TABLE[CODE_TABLE.length - 1]! }, x: 0, y: 0, rotation: 0, cells: [0] }];
    const unknown = emptyMonster();
    unknown.placements = [{ item: { kind: 'game', id: 'an_item_from_next_year' }, x: 0, y: 0, rotation: 0, cells: [0] }];
    expect(encodeMonsterCode(known).length).toBeLessThan(encodeMonsterCode(unknown).length);
    expect(decodeMonsterCode(encodeMonsterCode(unknown)).monster.placements[0]!.item).toEqual({ kind: 'game', id: 'an_item_from_next_year' });
  });

  it('keeps big numbers and decimals exact', () => {
    const m = emptyMonster();
    m.hp = 999_999_999_999_000;
    m.combat_power = 0.125;
    m.block = 4.2e6;
    const back = decodeMonsterCode(encodeMonsterCode(m)).monster;
    expect([back.hp, back.combat_power, back.block]).toEqual([999_999_999_999_000, 0.125, 4.2e6]);
  });

  it('catches a changed or missing character with the checksum', () => {
    const code = encodeMonsterCode(sample());
    const i = 10;
    const swapped = code.slice(0, i) + (code[i] === '0' ? '1' : '0') + code.slice(i + 1);
    expect(() => decodeMonsterCode(swapped)).toThrow(/damaged|cut off/);
    expect(() => decodeMonsterCode(code.slice(0, -1))).toThrow(/damaged|cut off/);
    expect(() => decodeMonsterCode(code.slice(0, -2))).toThrow(/damaged|cut off/);
  });

  it('tells build codes and monster codes apart', () => {
    expect(() => decodeMonsterCode('A12345')).toThrow(/build code/);
    expect(() => decodeBuildCode(encodeMonsterCode(sample()))).toThrow(/monster code/);
  });

  it('skips fields it does not know (a newer simulator) and still reads the rest', () => {
    // Hand-made v2 code: name record, an unknown top-level record #99, a placement with an unknown field #42.
    const utf = [...new TextEncoder().encode('Mantis')];
    const body = [2, 1, utf.length, ...utf, 99, 3, 7, 7, 7, 9, 7, 1, 1, 0, 42, 2, 5, 5];
    const crc = crc32(body);
    const code = 'M' + bytesToText([...body, (crc >>> 24) & 255, (crc >>> 16) & 255, (crc >>> 8) & 255, crc & 255]);
    const d = decodeMonsterCode(code);
    expect(d.version).toBe(2);
    expect(d.monster.name).toBe('Mantis');
    expect(d.monster.placements).toEqual([{ item: { kind: 'game', id: CODE_TABLE[0] }, x: 0, y: 0, rotation: 0, cells: [] }]);
    expect(d.warnings.join(' ')).toMatch(/newer simulator/);
    expect(d.warnings.join(' ')).toMatch(/#99/);
    expect(d.warnings.join(' ')).toMatch(/#42/);
  });

  it('base 85 text round-trips every length', () => {
    const rng = new Rng(7);
    for (let n = 0; n < 40; n++) {
      const bytes = Array.from({ length: n }, () => Math.floor(rng.next() * 256));
      expect([...textToBytes(bytesToText(bytes))]).toEqual(bytes);
    }
    expect([...textToBytes(bytesToText([255, 255, 255, 255, 255]))]).toEqual([255, 255, 255, 255, 255]);
  });

  it('crc32 matches the standard check value', () => {
    expect(crc32([...new TextEncoder().encode('123456789')])).toBe(0xcbf43926);
  });

  it('works out covered cells and names them', () => {
    const shape = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ];
    expect(coveredCells(shape, { x: 3, y: 4, rotation: 0 })).toEqual([27, 28, 29]);
    expect(coveredCells(shape, { x: 4, y: 4, rotation: 0 })).toBeNull();
    expect(coveredCells(shape, { x: 0, y: 0, rotation: 90 })).toEqual([0, 6, 12]);
    expect(emptyMonster().bag).toEqual({ width: 6, height: 5 }); // every enemy bag (user, 2026-12-12)
    expect(turnCells(shape, [{ x: 3, y: 0 }], 90).dots).toEqual([{ x: 0, y: 3 }]);
    expect([cellName(0), cellName(29)]).toEqual(['A1', 'F5']);
  });
});
