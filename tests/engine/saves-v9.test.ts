/**
 * Version 9 (user, 2026-12-12): a build can play a second hero at the same time (partner_hero, double-up event
 * modes). Frozen version-9 fixtures load the same as version 8, and the double-up build keeps its second hero.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { applySetup } from '../../src/engine/layoutSetup';
import { readAccount, readBuild, writeBuild } from '../../src/engine/saves';
import { validateLoadout } from '../../src/engine/validate';

const ROOT = join(__dirname, '..', '..');
const FIX = join(ROOT, 'tests', 'fixtures', 'saves');
const read = (...p: string[]) => readFileSync(join(FIX, ...p), 'utf8');
const yamls = (...p: string[]) => readdirSync(join(FIX, ...p)).filter((f) => f.endsWith('.yaml'));
const DUAL = 'trixie and raven double up.yaml';

describe('frozen version-9 saves', () => {
  it('every one loads without notes and the same as version 8', () => {
    const acc = readAccount(read('v9', 'profile.yaml'));
    expect(acc.version).toBe(9);
    expect(acc.notes).toEqual([]);
    expect(acc.profile).toEqual(readAccount(read('v8', 'profile.yaml')).profile);
    for (const f of yamls('v9', 'builds')) {
      const r = readBuild(read('v9', 'builds', f));
      expect(r.version, f).toBe(9);
      expect(r.notes, f).toEqual([]);
      if (yamls('v8', 'builds').includes(f)) expect(r.layout, f).toEqual(readBuild(read('v8', 'builds', f)).layout);
    }
  });

  it('the double-up build keeps its second hero, writes it back, and plays both heroes', () => {
    const r = readBuild(read('v9', 'builds', DUAL));
    expect(r.layout.hero).toBe('trixie');
    expect(r.layout.partner_hero).toBe('raven');
    expect(readBuild(writeBuild(r.layout)).layout).toEqual(r.layout);
    const data = loadGameDataFromDir(join(ROOT, 'data')).data;
    const profile = applySetup(readAccount(read('v9', 'profile.yaml')).profile, r.layout.setup);
    const lo = buildLoadout(data, profile, r.layout);
    expect([lo.hero?.name, lo.partner?.name]).toEqual(['Trixie', 'Raven']);
    expect(validateLoadout(lo).filter((i) => i.code === 'hero_not_owned' || i.code === 'unknown_hero')).toEqual([]);
  });
});
