/**
 * Version 10: Staff of the Sage is 4 cells long, not 3 (user, 2026-12-12). Builds saved with the 3-cell staff keep
 * its cells and grow at the end away from the dots; if that cell is blocked, it goes to the storage box with a note.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Cell, parseFootprint, placeFootprint, type Rotation } from '../../src/engine/bag';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { readBuild, writeBuild } from '../../src/engine/saves';
import { decodeBuildCode, DEFAULT_PARTS, encodeBuildCode } from '../../src/engine/saves/buildCode';
import { RESHAPED_ITEMS_V10, reshapedOrigin } from '../../src/engine/saves/migrate';
import { stringify } from 'yaml';

const ROOT = join(__dirname, '..', '..');
const data = loadGameDataFromDir(join(ROOT, 'data')).data;
const fixture = readFileSync(join(ROOT, 'tests', 'fixtures', 'saves', 'v9', 'edge', 'sage staff.yaml'), 'utf8');
const sage = RESHAPED_ITEMS_V10.staff_of_the_sage!;
const keys = (cs: Cell[]) => cs.map((c) => `${c.x},${c.y}`).sort();
const at = (from: string, x: number, y: number, rotation: Rotation) => placeFootprint(parseFootprint(from), { x, y, rotation });

const v9 = (placements: object[], extra: object = {}) => stringify({ version: 9, hero: 'mage', placements, ...extra });

describe('Staff of the Sage shape (version 10)', () => {
  it('is 4 cells long in the data, matching the migration', () => {
    const item = data.items.get('staff_of_the_sage')!;
    expect(item.shape).toHaveLength(4);
    expect(keys(item.shape!)).toEqual(keys(parseFootprint(sage.to).cells));
    expect(keys(item.dots!)).toEqual(keys(parseFootprint(sage.to).dots));
    expect(item.corrections?.some((c) => c.field === 'footprint')).toBe(true);
  });

  it.each([
    [0, { x: 0, y: 0 }, { x: 2, y: 5 }],
    [90, { x: -1, y: 0 }, { x: 1, y: 2 }],
    [180, { x: 0, y: -1 }, { x: 2, y: 1 }],
    [270, { x: 0, y: 0 }, { x: 5, y: 2 }],
  ] as const)('turned %i°: keeps its cells and dots, grows one cell at the end away from the dots', (rotation, shift, added) => {
    const r = reshapedOrigin(sage, 2, 2, rotation);
    expect({ x: r.x - 2, y: r.y - 2 }).toEqual(shift);
    expect(r.added).toEqual([added]);
    const before = at(sage.from, 2, 2, rotation);
    const after = at(sage.to, r.x, r.y, rotation);
    expect(keys(after.cells)).toEqual(keys([...before.cells, added]));
    expect(keys(after.dots)).toEqual(keys(before.dots));
  });
});

describe('Harpoon and Golden Harpoon shape (version 10)', () => {
  it.each(['harpoon', 'golden_harpoon'])('%s is 4 cells long with its dot below, matching the migration', (id) => {
    const item = data.items.get(id)!;
    const change = RESHAPED_ITEMS_V10[id]!;
    expect(keys(item.shape!)).toEqual(keys(parseFootprint(change.to).cells));
    expect(keys(item.dots!)).toEqual(keys(parseFootprint(change.to).dots));
    expect(item.shape).toHaveLength(4);
  });

  it.each([
    [0, { x: 0, y: -1 }, { x: 2, y: 1 }],
    [90, { x: 0, y: 0 }, { x: 5, y: 2 }],
    [180, { x: 0, y: 0 }, { x: 2, y: 5 }],
    [270, { x: -1, y: 0 }, { x: 1, y: 2 }],
  ] as const)('turned %i°: keeps its cells and dot, grows at the end away from the dot', (rotation, shift, added) => {
    const change = RESHAPED_ITEMS_V10.harpoon!;
    const r = reshapedOrigin(change, 2, 2, rotation);
    expect({ x: r.x - 2, y: r.y - 2 }).toEqual(shift);
    expect(r.added).toEqual([added]);
    const before = at(change.from, 2, 2, rotation);
    const after = at(change.to, r.x, r.y, rotation);
    expect(keys(after.cells)).toEqual(keys([...before.cells, added]));
    expect(keys(after.dots)).toEqual(keys(before.dots));
  });

  it('a version-9 build with both harpoons and the staff loads them grown, with one note', () => {
    const r = readBuild(v9([{ id: 'h', item: 'harpoon', x: 0, y: 1 }, { id: 'g', item: 'golden_harpoon', x: 2, y: 1, rotation: 180 }, { id: 's', item: 'staff_of_the_sage', x: 4, y: 0 }]), { data });
    expect(r.layout.placements.map((p) => [p.id, p.x, p.y])).toEqual([['h', 0, 0], ['g', 2, 1], ['s', 4, 0]]);
    expect(r.notes).toEqual([{ level: 'info', message: expect.stringMatching(/Harpoon, Golden Harpoon, Staff of the Sage are one cell longer now/) }]);
  });

  it('a harpoon at the top edge goes to the storage box', () => {
    const r = readBuild(v9([{ item: 'harpoon', x: 0, y: 0 }]), { data });
    expect(r.layout.placements).toEqual([]);
    expect(r.notes.at(-1)!.message).toMatch(/Harpoon is one cell longer now and it would stick out of the bag/);
  });
});

describe('version-9 builds with Staff of the Sage', () => {
  it('load with each staff grown away from its dots, and say so', () => {
    const r = readBuild(fixture, { data });
    expect(r.version).toBe(9);
    expect(r.layout.placements.map((p) => [p.id, p.x, p.y, p.rotation])).toEqual([
      ['up', 1, 1, 0],
      ['right', 2, 0, 90],
      ['down', 7, 1, 180],
      ['left', 3, 5, 270],
    ]);
    expect(r.layout.storage).toBeUndefined();
    expect(r.notes).toEqual([{ level: 'info', message: expect.stringMatching(/Staff of the Sage is one cell longer now, to match the game/) }]);
  });

  it('saved again, load without moving any more', () => {
    const first = readBuild(fixture, { data });
    const again = readBuild(writeBuild(first.layout), { data });
    expect(again.notes).toEqual([]);
    expect(again.layout.placements).toEqual(first.layout.placements);
  });

  it('a version-10 build is left alone', () => {
    const r = readBuild(stringify({ version: 10, placements: [{ item: 'staff_of_the_sage', x: 0, y: 0, rotation: 180 }] }), { data });
    expect(r.notes).toEqual([]);
    expect(r.layout.placements[0]).toMatchObject({ x: 0, y: 0, rotation: 180 });
  });

  it('a staff whose new cell is taken by another item goes to the storage box, with a note naming it', () => {
    const r = readBuild(v9([{ id: 's', item: 'staff_of_the_sage', x: 0, y: 0 }, { id: 'rock', item: 'rock', x: 0, y: 3 }]), { data }, '"mine"');
    expect(r.layout.placements.map((p) => p.id)).toEqual(['rock']);
    expect(r.layout.storage).toEqual([{ id: 's', item: 'staff_of_the_sage', x: 0, y: 0, rotation: 0, supply: false }]);
    expect(r.notes.at(-1)).toEqual({ level: 'warning', message: expect.stringMatching(/^"mine": Staff of the Sage is one cell longer now and Rock is in the way, so it was moved to the storage box/) });
  });

  it('a staff that would stick out of the bag goes to the storage box (ids are kept or made up as usual)', () => {
    const r = readBuild(v9([{ item: 'staff_of_the_sage', x: 4, y: 0, rotation: 180, supply: true }]), { data });
    expect(r.layout.placements).toEqual([]);
    expect(r.layout.storage).toEqual([{ item: 'staff_of_the_sage', x: 0, y: 0, rotation: 180, supply: true }]);
    expect(r.notes.at(-1)!.message).toMatch(/would stick out of the bag/);
  });

  it('a staff on a closed bag cell goes to the storage box', () => {
    const mask = new Array(48).fill(1);
    mask[4 * 8 + 0] = 0;
    const r = readBuild(v9([{ item: 'staff_of_the_sage', x: 0, y: 1 }], { bag: { mask } }), { data });
    expect(r.layout.placements).toEqual([]);
    expect(r.notes.at(-1)!.message).toMatch(/closed bag cell/);
  });

  it('a placement that was already broken is not moved for an unrelated problem', () => {
    const r = readBuild(v9([{ id: 's', item: 'staff_of_the_sage', x: 0, y: 0 }, { id: 'rock', item: 'rock', x: 0, y: 1 }]), { data });
    expect(r.layout.placements.map((p) => p.id)).toEqual(['s', 'rock']);
  });

  it('without the game data the staff still grows, it just is not checked', () => {
    const r = readBuild(v9([{ item: 'staff_of_the_sage', x: 4, y: 0, rotation: 180 }]));
    expect(r.layout.placements[0]).toMatchObject({ x: 4, y: -1 });
  });

  it('a build code made before the change opens with the staff grown', () => {
    const code = encodeBuildCode({ version: 9, hero: 'mage', placements: [{ item: 'staff_of_the_sage', x: 3, y: 2, rotation: 180 }] }, DEFAULT_PARTS);
    const r = readBuild(stringify(decodeBuildCode(code).build), { data });
    expect(r.layout.placements[0]).toMatchObject({ x: 3, y: 1, rotation: 180 });
  });
});
