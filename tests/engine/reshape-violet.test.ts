/**
 * Version 14: Violet Assassin takes up 3x2 in game, not a T (user, 2026-12-28). A copy in an older build stays over
 * the T's stem, on whichever side is free; if neither is, it goes to the storage box with a note.
 * Broom's numbers were corrected the same day.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { type Cell, parseFootprint, placeFootprint, type Rotation } from '../../src/engine/bag';
import { runBattle } from '../../src/engine/combat/battle';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { readBuild, writeBuild } from '../../src/engine/saves';
import { decodeBuildCode, DEFAULT_PARTS, encodeBuildCode } from '../../src/engine/saves/buildCode';
import { RESHAPED_ITEMS_V14, reshapedOrigin } from '../../src/engine/saves/migrate';
import { combatLoadout, ENEMY } from '../combat-fixture';

const ROOT = join(__dirname, '..', '..');
const data = loadGameDataFromDir(join(ROOT, 'data')).data;
const change = RESHAPED_ITEMS_V14.violet_assassin!;
const keys = (cs: readonly Cell[]) => cs.map((c) => `${c.x},${c.y}`).sort();
const at = (shape: string, x: number, y: number, rotation: Rotation) => placeFootprint(parseFootprint(shape), { x, y, rotation }).cells;
const NEW = '## / ## / ##';
const v13 = (placements: object[], extra: object = {}) => stringify({ version: 13, hero: 'raven', placements, ...extra });

describe('Violet Assassin (version 14)', () => {
  it('is 2 cells wide and 3 tall in the data, with the wiki shape kept as a correction', () => {
    const item = data.items.get('violet_assassin')!;
    expect(keys(item.shape!)).toEqual(['0,0', '0,1', '0,2', '1,0', '1,1', '1,2']);
    expect(item.corrections).toContainEqual({ field: 'footprint', wiki: '### / .#. / .#.', source: 'observed', verified: true });
  });

  it.each([0, 90, 180, 270] as const)('turned %i°: both places keep the stem and one arm of the T, and gain two cells', (rotation) => {
    const before = keys(at(change.from, 2, 2, rotation));
    for (const to of change.to) {
      const r = reshapedOrigin({ from: change.from, to }, 2, 2, rotation);
      const after = keys(at(NEW, r.x, r.y, rotation));
      expect(after.filter((c) => before.includes(c))).toHaveLength(4);
      expect(keys(r.added)).toEqual(after.filter((c) => !before.includes(c)));
      expect(r.added).toHaveLength(2);
    }
  });

  it('a version-13 build turned every way loads with every copy in the bag and one note', () => {
    const r = readBuild(readFileSync(join(ROOT, 'tests', 'fixtures', 'saves', 'v13', 'edge', 'violet assassin.yaml'), 'utf8'), { data });
    expect(r.version).toBe(13);
    expect(r.layout.placements.map((p) => p.id)).toEqual(['up', 'down', 'right', 'left']);
    expect(r.layout.storage).toBeUndefined();
    const cells = r.layout.placements.flatMap((p) => keys(at(NEW, p.x, p.y, p.rotation ?? 0)));
    expect(new Set(cells).size).toBe(24);
    expect(r.notes).toEqual([{ level: 'info', message: expect.stringMatching(/Violet Assassin takes up 3x2 cells now, to match the game/) }]);
    // Saved again, nothing moves any more.
    const again = readBuild(writeBuild(r.layout), { data });
    expect(again.notes).toEqual([]);
    expect(again.layout.placements).toEqual(r.layout.placements);
  });

  it('takes the other side when an item is in the way', () => {
    const r = readBuild(v13([{ id: 'v', item: 'violet_assassin', x: 0, y: 0 }, { id: 'rock', item: 'rock', x: 0, y: 1 }]), { data });
    expect(r.layout.placements.map((p) => [p.id, p.x, p.y])).toEqual([['v', 1, 0], ['rock', 0, 1]]);
    expect(r.notes.filter((n) => n.level === 'warning')).toEqual([]);
  });

  it('goes to the storage box when both sides are blocked, with a note naming why', () => {
    const r = readBuild(v13([{ id: 'v', item: 'violet_assassin', x: 0, y: 0 }, { id: 'a', item: 'rock', x: 0, y: 1 }, { id: 'b', item: 'rock', x: 2, y: 2 }]), { data }, '"mine"');
    expect(r.layout.placements.map((p) => p.id)).toEqual(['a', 'b']);
    expect(r.layout.storage).toEqual([{ id: 'v', item: 'violet_assassin', x: 0, y: 0, rotation: 0, supply: false }]);
    expect(r.notes.at(-1)).toEqual({ level: 'warning', message: expect.stringMatching(/^"mine": Violet Assassin takes up 3x2 cells now and Rock is in the way, so it was moved to the storage box/) });
  });

  it('two copies that only fit side by side one way both stay in the bag', () => {
    // Interlocked Ts: the second one's first place would land on the first one.
    const r = readBuild(v13([{ id: 'a', item: 'violet_assassin', x: 0, y: 0 }, { id: 'b', item: 'violet_assassin', x: 1, y: 1, rotation: 180 }]), { data });
    expect(r.layout.placements.map((p) => p.id).sort()).toEqual(['a', 'b']);
    const cells = r.layout.placements.flatMap((p) => keys(at(NEW, p.x, p.y, p.rotation ?? 0)));
    expect(new Set(cells).size).toBe(12);
  });

  it('copies in the storage box and version-14 builds are left alone', () => {
    const stored = readBuild(v13([], { storage: [{ item: 'violet_assassin', x: 1.5, y: 2 }] }), { data });
    expect(stored.notes).toEqual([]);
    expect(stored.layout.storage).toHaveLength(1);
    const now = readBuild(stringify({ version: 14, placements: [{ item: 'violet_assassin', x: 3, y: 1 }] }), { data });
    expect(now.notes).toEqual([]);
    expect(now.layout.placements[0]).toMatchObject({ x: 3, y: 1 });
  });

  it('a build code made before the change opens with the new shape', () => {
    const code = encodeBuildCode({ version: 13, hero: 'raven', placements: [{ item: 'violet_assassin', x: 5, y: 0 }, { item: 'rock', x: 5, y: 1 }] }, DEFAULT_PARTS);
    const r = readBuild(stringify(decodeBuildCode(code).build), { data });
    expect(r.layout.placements[0]).toMatchObject({ item: 'violet_assassin', x: 6, y: 0 });
  });
});

describe('Broom (user, 2026-12-31: "2.69m block on broom with these stats so like 5%" at 53.87M HP)', () => {
  it('gains 0.05x Block every 3 s, with the wiki cooldown kept as a correction', () => {
    const broom = data.items.get('broom')!;
    expect(broom.corrections).toContainEqual({ field: 'stats.cooldown', wiki: 5.5, source: 'observed', verified: true });
    const lo = combatLoadout(['broom'], '', data);
    const r = runBattle(lo, ENEMY({ traits: ['short_time_limit'] }), { durationS: 7, log: true });
    const gains = r.log!.filter((e) => e.type === 'block' && e.side === 'player');
    expect(gains.map((e) => e.t)).toEqual([3, 6]);
    for (const e of gains) expect(e.amount! / r.player.maxHp).toBeCloseTo(0.05, 5);
  });
});
