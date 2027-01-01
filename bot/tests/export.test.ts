import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { loadGameData } from '../../src/engine/loader';
import { encodeMonsterCode, emptyMonster } from '../../src/engine/saves/monsterCode';
import { loadConfig } from '../src/config';
import { appendEntries, entryId, idsIn, toEntry } from '../src/export';
import { exportApproved, exportDue } from '../src/exporter';
import { GitHub } from '../src/github';
import { Store } from '../src/store';

const cfg = loadConfig();

function code() {
  const m = emptyMonster();
  m.name = 'Young Frostfang';
  m.grade = 'normal';
  m.hp = 45_840_000;
  m.combat_power = 5_140_000;
  m.custom_items = [{ name: 'Snowball', shape: [{ x: 0, y: 0 }], dots: [], damage: 85_400, cooldown: 1.7, accuracy: 85, tags: ['weapon'], effect_text: 'On Hit: Inflict 7 Freeze', based_on: 'snowball' }];
  m.placements = [
    { item: { kind: 'custom', index: 0 }, x: 3, y: 1, rotation: 0, cells: [9] },
    { item: { kind: 'game', id: 'junk' }, x: 0, y: 4, rotation: 0, cells: [24] },
  ];
  return encodeMonsterCode(m);
}

function storeWith(...cws: [number, number][]) {
  const store = new Store();
  for (const [chapter, wave] of cws) {
    const id = store.createSubmission('u1', false, 1);
    store.finish(id, [{ chapter, wave, name: 'Young Frostfang', hp: 45_840_000, power: 5_140_000, power_estimated: 0, code: code() }], []);
  }
  return store;
}

// The file's comment header only: the real file fills up with approved monsters.
const HEADER = readFileSync('data/chapter_monsters.yaml', 'utf8').split(/^(?=- )/m)[0]!;

/** A pretend GitHub that keeps files and PRs in memory. */
function fakeGitHub() {
  const files = new Map<string, string>([['main', HEADER]]);
  const pulls = new Map<number, { state: string; head: string; body: string }>();
  const log: string[] = [];
  const gh = {
    headSha: async () => 'sha-main',
    createBranch: async (name: string) => void (files.set(name, files.get('main')!), log.push(`branch ${name}`)),
    readFile: async (_p: string, ref: string) => (files.has(ref) ? { text: files.get(ref)!, sha: `sha-${ref}` } : null),
    writeFile: async (_p: string, branch: string, text: string) => void (files.set(branch, text), log.push(`write ${branch}`)),
    openPull: async (head: string, _t: string, body: string) => (pulls.set(pulls.size + 1, { state: 'open', head, body }), { number: pulls.size, html_url: `https://x/pull/${pulls.size}` }),
    pull: async (n: number) => ({ state: pulls.get(n)!.state, merged: false, head: { ref: pulls.get(n)!.head }, html_url: `https://x/pull/${n}`, body: pulls.get(n)!.body }),
    updatePullBody: async (n: number, body: string) => void (pulls.get(n)!.body = body),
    assign: async (n: number, who: string) => void log.push(`assign ${n} ${who}`),
  };
  return { gh: gh as unknown as GitHub, files, pulls, log };
}

describe('approved monsters → data/chapter_monsters.yaml', () => {
  it('turns a saved monster into a readable entry the site loader accepts', () => {
    const store = storeWith([66, 1]);
    store.review(1, 'approved', 'mod1');
    const [row] = store.byReview('approved');
    const e = toEntry(row!, false, new Set());
    expect(e).toMatchObject({ id: 'ch066_w01', chapter: 66, wave: 1, name: 'Young Frostfang', grade: 'normal', hp: '45.84M', power: '5.14M', source: 'discord_submission', verified: false, notes: 'Approved on Discord.' });
    expect(e.bag).toEqual([{ item: 'Snowball', cells: ['D2'] }, { item: 'junk', cells: ['A5'] }]);
    expect(e.custom_items[0]).toMatchObject({ name: 'Snowball', damage: '85.4K', based_on: 'snowball', effect_text: 'On Hit: Inflict 7 Freeze' });
    const text = appendEntries(HEADER, [e]);
    const loaded = loadGameData([{ path: 'chapter_monsters.yaml', text }]);
    expect(loaded.issues.filter((i) => i.file === 'chapter_monsters.yaml')).toEqual([]);
    expect(loaded.data.chapter_monsters).toHaveLength(1);
    expect(text.startsWith(HEADER)).toBe(true); // the comments stay
  });

  it('never reuses an id that is already in the file', () => {
    expect(entryId(6, 3)).toBe('ch006_w03');
    const taken = idsIn('- id: ch066_w01\n  chapter: 66\n');
    const store = storeWith([66, 1]);
    store.review(1, 'approved', 'mod1');
    expect(toEntry(store.byReview('approved')[0]!, false, taken).id).toBe('ch066_w01_2');
  });

  it('opens one PR, then adds to it while it is open, and starts a new one after it is merged', async () => {
    const store = storeWith([66, 1], [67, 2]);
    const { gh, files, pulls, log } = fakeGitHub();
    expect(await exportApproved(store, gh, cfg, () => {})).toEqual({ count: 0 }); // nothing approved
    store.review(1, 'approved', 'mod1');
    const first = await exportApproved(store, gh, cfg, () => {}, Date.UTC(2026, 11, 13));
    expect(first).toEqual({ count: 1 });
    expect(log).toContain('assign 1 ogsimulator');
    expect(store.byReview('exported').map((r) => r.pr)).toEqual([1]);
    expect(pulls.get(1)!.body).toMatch(/66-1 Young Frostfang[\s\S]*## Patch notes\n```text\n```/);

    store.review(2, 'approved', 'mod1');
    const second = await exportApproved(store, gh, cfg, () => {}, Date.UTC(2026, 11, 14));
    expect(second).toEqual({ count: 1, addedTo: true });
    const branch = pulls.get(1)!.head;
    expect(idsIn(files.get(branch)!)).toEqual(new Set(['ch066_w01', 'ch067_w02']));
    expect(pulls.get(1)!.body).toMatch(/66-1[\s\S]*67-2/);
    // Exported monsters can't be approved or rejected any more.
    expect(store.review(1, 'rejected', 'x')).toBe(0);

    pulls.get(1)!.state = 'closed';
    const s3 = storeWith([70, 1]);
    s3.set('export:pr', '1');
    s3.review(1, 'approved', 'mod1');
    expect(await exportApproved(s3, gh, cfg, () => {})).toEqual({ count: 1 });
    expect(s3.byReview('exported').map((r) => r.pr)).toEqual([2]);
  });

  it('opens a second PR only when the first is gone, not when GitHub has a problem', async () => {
    const { gh, log } = fakeGitHub();
    const store = storeWith([66, 1]);
    store.set('export:pr', '70');
    store.review(1, 'approved', 'mod1');
    const answer = (status: number) => new GitHub({ token: 't', repo: 'a/b', base: 'main', fetch: async () => new Response('{"message":"x"}', { status }) });
    gh.pull = (n) => answer(502).pull(n);
    await expect(exportApproved(store, gh, cfg, () => {})).rejects.toThrow(/502/);
    expect(log).toEqual([]);
    expect(store.get('export:pr')).toBe('70');
    expect(store.byReview('approved')).toHaveLength(1); // still waiting for the next round
    gh.pull = (n) => answer(404).pull(n);
    expect(await exportApproved(store, gh, cfg, () => {})).toEqual({ count: 1 });
    expect(store.get('export:pr')).toBe('1');
  });

  it('logs a PR text or assignee that could not be set, and goes on', async () => {
    const { gh } = fakeGitHub();
    gh.assign = gh.updatePullBody = async () => Promise.reject(new Error('GitHub: 403'));
    const store = storeWith([66, 1], [67, 2]);
    const logs: string[] = [];
    store.review(1, 'approved', 'mod1');
    expect(await exportApproved(store, gh, cfg, (m) => void logs.push(m))).toEqual({ count: 1 });
    store.review(2, 'approved', 'mod1');
    expect(await exportApproved(store, gh, cfg, (m) => void logs.push(m))).toEqual({ count: 1, addedTo: true });
    expect(logs).toEqual(['assigning the data PR: GitHub: 403', 'updating the text of the data PR: GitHub: 403']);
  });

  it('is due once a day', () => {
    const store = new Store();
    expect(exportDue(store, cfg, 1000)).toBe(true);
    store.set('export:last', '1000');
    expect(exportDue(store, cfg, 1000 + 23 * 3600_000)).toBe(false);
    expect(exportDue(store, cfg, 1000 + 24 * 3600_000)).toBe(true);
  });
});

describe('reviews in the store', () => {
  afterEach(() => {});
  it('a rejected submission frees its round; undo brings it back', () => {
    const store = storeWith([66, 1]);
    expect(store.documented()).toEqual(new Set(['66-1']));
    expect(store.byReview('pending')).toHaveLength(1);
    store.review(1, 'rejected', 'mod1');
    expect(store.documented()).toEqual(new Set());
    store.review(1, 'pending', 'mod1');
    expect(store.documented()).toEqual(new Set(['66-1']));
  });

  it('adds the review columns to an old database', () => {
    const store = new Store();
    store.db.exec('DROP TABLE monsters; CREATE TABLE monsters (id INTEGER PRIMARY KEY AUTOINCREMENT, submission_id INTEGER, chapter INTEGER, wave INTEGER, name TEXT, hp REAL, power REAL, power_estimated INTEGER, code TEXT, created_at INTEGER)');
    store.db.exec("INSERT INTO monsters (submission_id, chapter, wave, name, power_estimated, code, created_at) VALUES (1, 5, 1, 'Old', 0, 'Mxxxxxxx', 0)");
    (store as unknown as { migrate: () => void }).migrate();
    expect(store.byReview('pending')).toHaveLength(1);
  });
});
