import { describe, expect, it } from 'vitest';
import { emptyMonster } from '../../src/engine/saves/monsterCode';
import { estimatePower, ratios, relativeError, samplesFrom } from '../src/catalogue';
import { Store, monthOf } from '../src/store';

describe('weapon catalogue', () => {
  it('learns damage ÷ power per weapon (median) and estimates power from it', () => {
    const t = ratios([
      { name: 'Snowball', damage: 100, power: 1000 },
      { name: 'snowball', damage: 300, power: 1000 },
      { name: 'Snowball', damage: 200, power: 1000 },
      { name: 'Claw', damage: 50, power: 0 },
    ]);
    expect(t.get('snowball')).toMatchObject({ ratio: 0.2, samples: 3 });
    expect(t.has('claw')).toBe(false);
    const m = { ...emptyMonster(), custom_items: [{ name: 'Snowball', shape: [{ x: 0, y: 0 }], dots: [], tags: [], damage: 400 }] };
    expect(estimatePower(m, t)).toEqual({ power: 2000, from: ['Snowball'] });
    expect(estimatePower({ ...m, custom_items: [] }, t)).toBeNull();
    expect(relativeError(1100, 1000)).toBeCloseTo(0.1);
    expect(samplesFrom({ ...m, combat_power: 4000 })).toEqual([{ name: 'Snowball', damage: 400, power: 4000 }]);
    expect(samplesFrom(m)).toEqual([]);
  });
});

describe('store (SQLite)', () => {
  it('keeps submissions, finished monsters, documented rounds and samples', () => {
    let t = 1000;
    const s = new Store(':memory:', () => t);
    const id = s.createSubmission('u1', false, 1);
    s.update(id, { thread_id: 'th1', chapter: 66, wave: 1 });
    expect(s.byThread('th1')!.id).toBe(id);
    expect(s.openFor('u1')).toHaveLength(1);
    t = 5000;
    expect(s.idle(500)).toHaveLength(0);
    expect(s.idle(2000)).toHaveLength(1);
    s.finish(id, [{ chapter: 66, wave: 1, name: 'Young Frostfang', hp: 45.84e6, power: 5.14e6, power_estimated: 0, code: 'Mabc' }], [{ name: 'Snowball', damage: 85400, power: 5.14e6 }]);
    expect(s.getSubmission(id)!.status).toBe('done');
    expect(s.openFor('u1')).toHaveLength(0);
    expect(s.documented()).toEqual(new Set(['66-1']));
    expect(s.monstersAt(66, 1)[0]!.name).toBe('Young Frostfang');
    expect(s.weaponSamples()).toHaveLength(1);
    s.close();
  });

  it('lists finished threads still to close: saved after a while, cancelled almost at once', () => {
    let t = 1000;
    const s = new Store(':memory:', () => t);
    const done = s.createSubmission('u', false, 0);
    const gone = s.createSubmission('u', false, 0);
    const open = s.createSubmission('u', false, 0);
    s.update(done, { thread_id: 'a', status: 'done' });
    s.update(gone, { thread_id: 'b', status: 'cancelled' });
    s.update(open, { thread_id: 'c' });
    expect(s.closable(500, 500)).toHaveLength(0);
    expect(s.closable(500, 2000).map((r) => r.thread_id)).toEqual(['b']);
    expect(s.closable(2000, 2000).map((r) => r.thread_id).sort()).toEqual(['a', 'b']);
    s.update(gone, { thread_id: null });
    expect(s.closable(2000, 2000).map((r) => r.thread_id)).toEqual(['a']);
  });

  it('learns gauntlets, trait icons, spend and settings', () => {
    const s = new Store();
    s.addGauntlet(38);
    s.addGauntlet(38);
    expect(s.gauntlets()).toEqual([38]);
    expect(s.saveTrait('Freeze', null, 'The enemy inflicts Freeze')).toBe(false);
    expect(s.saveTrait('Freeze', 'traits/freeze.png', null)).toBe(true);
    expect(s.saveTrait('Freeze', 'traits/other.png', null)).toBe(false);
    expect(s.traitIcon('Freeze')).toBe('traits/freeze.png');
    s.addSpend('2026-12', 0.03);
    s.addSpend('2026-12', 0.02);
    expect(s.spent('2026-12')).toBeCloseTo(0.05);
    expect(monthOf(Date.UTC(2026, 11, 12))).toBe('2026-12');
    s.set('listing', 'm1');
    s.set('listing', 'm2');
    expect(s.get('listing')).toBe('m2');
    expect(s.get('nope')).toBeNull();
  });
});

describe('the build ladder in the store', () => {
  it('always shows what was written last, also after a build is gone', () => {
    const s = new Store();
    const add = (code: string) => s.addLadderBuild({ league: 'master', code, name: '', player: null, added_by: 'x' })!;
    const [a, b] = [add('A'), add('B')];
    expect(add('A')).toBeNull();
    expect(s.ladderBuilds().map((r) => r.code)).toEqual(['A', 'B']);
    expect(s.ladderPair(a, b)).toBeUndefined();
    s.saveLadderPair({ a, b, won: 3, fights: 4, rules: 'r1' });
    s.saveLadderPair({ a, b, won: 1, fights: 4, rules: 'r2' });
    expect(s.ladderPair(b, a)).toEqual({ a, b, won: 1, fights: 4, rules: 'r2' });
    s.saveLadderFacts(a, 'Spike', '{}', 'p1');
    s.ladderTold([a]);
    expect(s.ladderBuilds()[0]).toMatchObject({ name: 'Spike', told: 1 });
    const before = s.ladderVersion;
    s.removeLadderBuild(b);
    expect(s.ladderVersion).toBeGreaterThan(before);
    s.saveLadderPair({ a, b, won: 1, fights: 4, rules: 'r2' });
    expect(s.ladderPair(a, b)).toBeUndefined();
    expect(s.ladderPairs()).toEqual([]);
    expect(s.ladderBuilds().map((r) => r.code)).toEqual(['A']);
  });

  it('finds entries and monsters by an index', () => {
    const s = new Store();
    const plan = (sql: string) => (s.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((r) => r.detail).join();
    expect(plan("SELECT * FROM puzzle_entries WHERE code = 'x' ORDER BY id")).toContain('puzzle_entries_code');
    expect(plan('SELECT * FROM monsters WHERE submission_id = 1')).toContain('monsters_submission');
  });
});

describe('kept after the thread is gone', () => {
  it('keeps the ticket chat in order, and lets a submission be read again', () => {
    let now = 1;
    const store = new Store(':memory:', () => now++);
    const a = store.createSubmission('u', false, 0);
    store.logTicket(a, 'player', '66-1');
    store.logTicket(a, 'bot', '   ');
    store.logTicket(a, 'bot', 'Step 1');
    expect(store.ticketLog(a).map((l) => `${l.who}: ${l.text}`)).toEqual(['player: 66-1', 'bot: Step 1']);
    store.finish(a, [{ chapter: 66, wave: 1, name: 'X', hp: null, power: null, power_estimated: 0, code: 'Mabc' }], []);
    expect(store.documented()).toEqual(new Set(['66-1']));
    expect(store.documented(a)).toEqual(new Set()); // its own monster is no duplicate when read again
    expect(store.clearMonsters(a)).toBe(1);
    expect(store.monstersOf(a)).toEqual([]);
  });
});
