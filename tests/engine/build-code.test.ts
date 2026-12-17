/**
 * Build codes (user, 2026-11-24): a build as one short line of text, keyboard characters only (no Discord
 * formatting symbols), optionally with the account. Every frozen save fixture survives the round trip.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { readAccount, readBuild, writeAccount, writeBuild } from '../../src/engine/saves';
import { CODE_ALPHABET, DEFAULT_PARTS, decodeBuildCode, encodeBuildCode, looksLikeCode, mergeCodeParts } from '../../src/engine/saves/buildCode';
import { missingCodeStrings } from '../../src/engine/saves/codeStrings';
import { CODE_TABLE } from '../../src/engine/saves/codeTable';
import { parse } from 'yaml';

const ROOT = join(__dirname, '..', '..');
const FIX = join(ROOT, 'tests', 'fixtures', 'saves', 'v8');
const CODES = join(ROOT, 'tests', 'fixtures', 'codes', 'A');
const builds = readdirSync(join(FIX, 'builds')).filter((f) => f.endsWith('.yaml'));
const ALL = { build: true, gear: true, pets: true, skins: true, battle: true };
/** A build file as the app writes it (no instance ids: codes make them again). */
const file = (name: string) => parse(writeBuild(readBuild(readFileSync(join(FIX, 'builds', name), 'utf8')).layout)) as Record<string, unknown>;
const noIds = (l: ReturnType<typeof readBuild>['layout']) => ({
  ...l,
  placements: l.placements.map(({ id: _i, ...p }) => p),
  ...(l.storage ? { storage: l.storage.map(({ id: _i, ...s }) => s) } : {}),
});
/** Open a code's build the way the app does. */
const open = (code: string) => readBuild(stringify(decodeBuildCode(code).build));

describe('build codes', () => {
  it('use 85 characters: no Discord formatting (* _ ~ ` | > \\), no : or @, no spaces', () => {
    expect(new Set(CODE_ALPHABET).size).toBe(85);
    for (const ch of '*_~`|>\\:@ ') expect(CODE_ALPHABET).not.toContain(ch);
  });

  it('every frozen build comes back the same (all parts), and the code is short', () => {
    for (const f of builds) {
      const before = readBuild(writeBuild(readBuild(readFileSync(join(FIX, 'builds', f), 'utf8')).layout));
      const code = encodeBuildCode(file(f), ALL);
      expect(looksLikeCode(code), f).toBe(true);
      const after = open(code);
      expect(after.notes, f).toEqual([]);
      expect(noIds(after.layout), f).toEqual(noIds(before.layout));
    }
  });

  it('a full build (name, 17 items, 6 gear pieces, pets, skin) fits in about 130 characters', () => {
    const f = file('trixie spike.yaml');
    expect((f.placements as unknown[]).length).toBe(17);
    expect(encodeBuildCode(f, DEFAULT_PARTS).length).toBeLessThan(135);
  });

  it('by default: build, gear, pets and skins, not the battle settings', () => {
    const f = file('chapter and on-hit.yaml');
    expect(f.battle).toBeDefined();
    const d = decodeBuildCode(encodeBuildCode(f, DEFAULT_PARTS));
    expect(d.parts).toEqual(DEFAULT_PARTS);
    expect(d.build.battle).toBeUndefined();
    expect(d.build.gear).toEqual(f.gear);
    expect(d.account).toBeNull();
  });

  it('with the account: the whole profile comes back', () => {
    const acc = readAccount(readFileSync(join(FIX, 'profile.yaml'), 'utf8'));
    const accFile = parse(writeAccount(acc.profile, null)) as Record<string, unknown>;
    const d = decodeBuildCode(encodeBuildCode(file('raven.yaml'), DEFAULT_PARTS, accFile));
    const back = readAccount(stringify(d.account));
    expect(back.notes).toEqual([]);
    expect(back.profile).toEqual(acc.profile);
  });

  it('a mistyped, cut-off or foreign code is refused with a reason', () => {
    const code = encodeBuildCode(file('raven.yaml'), DEFAULT_PARTS);
    const typo = code.slice(0, 10) + (code[10] === 'a' ? 'b' : 'a') + code.slice(11);
    expect(() => decodeBuildCode(typo)).toThrow(/damaged|cut off/);
    expect(() => decodeBuildCode(code.slice(0, -3))).toThrow(/damaged|cut off/);
    expect(() => decodeBuildCode('hello world')).toThrow();
    expect(() => decodeBuildCode('version: 8\nhero: raven')).toThrow(/isn't a build-code character|isn't a build code/);
    // Spaces and line breaks picked up when copying don't matter.
    expect(decodeBuildCode(`  ${code.slice(0, 20)}\n${code.slice(20)} `).build).toEqual(decodeBuildCode(code).build);
  });

  it('ids not in the table are written out in full', () => {
    const f = { ...file('raven.yaml'), placements: [{ item: 'a_brand_new_item', x: 1, y: 2, rotation: 90 }] };
    expect(decodeBuildCode(encodeBuildCode(f, DEFAULT_PARTS)).build.placements).toEqual([{ item: 'a_brand_new_item', x: 1, y: 2, rotation: 90 }]);
  });
});

describe('opening a code over the open build', () => {
  it('the parts in the code replace those parts; the rest stays', () => {
    const mine = file('raven.yaml');
    const theirs = file('trixie spike.yaml');
    const merged = mergeCodeParts(mine, theirs, { build: true, gear: false, pets: false, skins: true, battle: false });
    expect(merged.placements).toEqual(theirs.placements);
    expect(merged.hero).toBe(theirs.hero);
    expect(merged.skins).toEqual(theirs.skins);
    expect(merged.gear).toEqual(mine.gear);
    expect(merged.pets).toEqual(mine.pets);
  });
});

describe('the code table', () => {
  const data = loadGameDataFromDir(join(ROOT, 'data')).data;

  it('has every id and save field, so codes stay short (run `npm run code-table` if this fails)', () => {
    expect(missingCodeStrings(data, CODE_TABLE)).toEqual([]);
    expect(new Set(CODE_TABLE).size).toBe(CODE_TABLE.length);
  });

  it('frozen codes (format A) still open as the same builds', () => {
    const files = readdirSync(CODES);
    expect(files.filter((x) => x.endsWith('.txt')).length).toBe(3);
    for (const f of files.filter((x) => x.endsWith('.txt'))) {
      const code = readFileSync(join(CODES, f), 'utf8').trim();
      const d = decodeBuildCode(code);
      expect(stringify(d.build), f).toBe(readFileSync(join(CODES, f.replace(/\.txt$/, '.yaml')), 'utf8'));
      const acc = f.replace(/\.txt$/, '.account.yaml');
      if (files.includes(acc)) expect(stringify(d.account), f).toBe(readFileSync(join(CODES, acc), 'utf8'));
      else expect(d.account, f).toBeNull();
      // And they open with no notes.
      expect(readBuild(stringify(d.build)).notes, f).toEqual([]);
    }
  });
});
