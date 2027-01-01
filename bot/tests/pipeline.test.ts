import { decodeMonsterCode } from '../../src/engine/saves/monsterCode';
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { loadConfig } from '../src/config';
import { buildRequest, costUsd, fromWire, type Reading } from '../src/extract';
import { prepareShot, decodeImage } from '../src/images';
import { finishTicket, readTicket, type ReadDeps } from '../src/pipeline';
import { type Ticket, afterReading, newTicket } from '../src/session';
import { Store } from '../src/store';
import { fakeClaude, toWire } from './helpers';

const cfg = loadConfig();
const data = loadGameDataFromDir('data').data;
const fixture = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url));

const reading: Reading = {
  chapter: 66,
  wave: 1,
  wave_total: 12,
  chapter_name: 'Pitch-Black Crossroads',
  monsters: [
    {
      name: 'Young Frostfang',
      hp: '45.84M',
      power: '5.14M',
      screenshots: [2, 3, 4],
      traits: [{ name: 'Freeze', tooltip: 'The enemy inflicts Freeze on the Hero.' }, { name: null, tooltip: null }],
      bag: [{ item: 'Snowball', cells: ['D2'] }, { item: 'Snowball', cells: ['B3'] }],
    },
  ],
  items: [{ name: 'Snowball', screenshot: 3, rarity: 'Uncommon', damage: '85.4K', cooldown: 1.7, accuracy: 85, crit_chance: null, hits: null, block: null, uses_per_battle: 2, tags: ['weapon'], effect_text: 'On Hit: Inflict 7 Freeze', unclear: null }],
  problems: [],
};

function ticket(files: string[], patch: Partial<Ticket> = {}): Ticket {
  return { ...newTicket(1, 'u', 'questions'), gauntlet: false, junk: 0, step: { kind: 'reading' }, pictures: files.map((f) => ({ url: f, name: f, from: 'enemy' })), ...patch };
}

function deps(claude = fakeClaude(reading), store = new Store(), dataDir: string | null = null): ReadDeps {
  return { cfg, data, store, claude: claude.client, fetchBytes: async (u) => fixture(u), dataDir, now: () => Date.UTC(2026, 11, 12), problem: () => {} };
}

describe('reading a submission', () => {
  it('sends labelled crops, not whole screenshots, with the fallback beta on', () => {
    const shots = ['ch66-battle.jpg', 'ch66-bag-tooltip.jpg', 'ch66-card.jpg'].map((f, i) => prepareShot(decodeImage(fixture(f)), i + 1, cfg));
    const req = buildRequest(cfg, shots, { gauntlet: false, junk: 0, traitNames: ['Freeze'] });
    expect(req.model).toBe('claude-sonnet-5-5');
    expect(req.betas).toEqual(['server-side-fallback-2026-07-01']);
    expect(req.fallbacks).toBe('default');
    const content = req.messages[0]!.content;
    expect(content.filter((c) => c.type === 'image')).toHaveLength(5);
    expect(content.some((c) => c.type === 'text' && /item card/.test(c.text))).toBe(true);
    // The API refuses schemas with more than 16 nullable / union fields (it did: 18, every reading failed).
    const schema = JSON.stringify(req.output_config.format);
    expect((schema.match(/"anyOf"|"type":\[/g) ?? []).length).toBe(0);
    // Junk is not looked for (owner: the player gives the count, the bot places it), and Claude reads no grade.
    expect(JSON.stringify(content)).not.toMatch(/junk item\(s\)/);
    expect(JSON.stringify(req.system)).toMatch(/Leave junk items .* out of the bag list/);
    expect(schema).not.toMatch(/grade/);
  });

  it('caches the instructions and trait list, and prices cache reads and writes', () => {
    const shots = ['ch66-card.jpg'].map((f, i) => prepareShot(decodeImage(fixture(f)), i + 1, cfg));
    const a = buildRequest(cfg, shots, { gauntlet: false, junk: 0, traitNames: ['Freeze', 'Burn'] });
    const b = buildRequest(cfg, shots, { gauntlet: true, junk: 3, traitNames: ['Freeze', 'Burn'] });
    expect(a.system).toHaveLength(1);
    expect(a.system[0]!.cache_control).toEqual({ type: 'ephemeral' });
    expect(a.system[0]!.text).toMatch(/Known trait names: Freeze, Burn\.$/);
    // The cached part must not change between submissions.
    expect(JSON.stringify(a.system)).toBe(JSON.stringify(b.system));
    expect(JSON.stringify(a.messages)).not.toMatch(/Known trait names/);
    // Sonnet 5.5: $2 in, $10 out, $2.50 cache write, $0.10 cache read per million.
    expect(costUsd(cfg, { input: 1_000_000, cacheRead: 1_000_000, cacheWrite: 1_000_000, output: 1_000_000 })).toBeCloseTo(14.6);
  });

  it('turns "not shown" answers ("" / 0 / -1) back into nulls', () => {
    const w = toWire(reading);
    w.items[0]!.crit_chance = -1;
    w.items[0]!.accuracy = 0; // 0 % is a real value
    w.monsters[0]!.power = '';
    w.chapter = 0;
    const r = fromWire(w);
    expect(r.items[0]).toMatchObject({ crit_chance: null, accuracy: 0, unclear: null, damage: '85.4K' });
    expect(r.monsters[0]).toMatchObject({ power: null, hp: '45.84M' });
    expect(r.chapter).toBeNull();
  });

  it('builds the monster, a test link, and keeps the pictures and trait icons', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ogbot-'));
    const store = new Store();
    const out = await readTicket(deps(fakeClaude(reading), store, dir), ticket(['ch66-battle.jpg', 'ch66-bag-tooltip.jpg', 'ch66-card.jpg', 'ch66-power.jpg']));
    expect(out.stop).toBeUndefined();
    expect(out.cw).toEqual({ chapter: 66, wave: 1 });
    expect(out.built[0]).toMatchObject({ wave: 1, name: 'Young Frostfang', hp: 45_840_000, power: 5_140_000, powerEstimated: false });
    expect(out.built[0]!.link).toMatch(/#monster=T/);
    expect(out.missing).toEqual([]);
    expect(existsSync(join(dir, 'submissions', '1', '2-ch66-bag-tooltip.jpg'))).toBe(true);
    expect(existsSync(join(dir, 'traits', 'freeze.png'))).toBe(true);
    expect(store.spent('2026-12')).toBeCloseTo((6000 * 2 + 1500 * 10) / 1e6);
  });

  it('says so when a picture is no PNG or JPEG', async () => {
    const reported: unknown[] = [];
    const d = { ...deps(), fetchBytes: async (u: string) => (u === 'notes.png' ? new Uint8Array([1, 2, 3]) : fixture(u)), problem: (...x: unknown[]) => void reported.push(x) };
    const out = await readTicket(d, ticket(['ch66-bag-tooltip.jpg', 'notes.png', 'ch66-power.jpg']));
    expect(out.problems).toContain("Picture 2 (notes.png) isn't a PNG or JPEG screenshot I can open.");
    expect(out.missing).toEqual([]);
    expect(reported).toEqual([]);
  });

  it('reports a download that failed and asks for that picture again', async () => {
    const reported: [string, string][] = [];
    const broken = { fetchBytes: async (u: string) => (u === 'gone.png' ? Promise.reject(new Error('Download failed (503).')) : fixture(u)), problem: (where: string, e: unknown) => void reported.push([where, (e as Error).message]) };
    const out = await readTicket({ ...deps(), ...broken }, ticket(['ch66-bag-tooltip.jpg', 'gone.png', 'ch66-power.jpg']));
    expect(out.stop).toBeUndefined();
    expect(out.problems.join(' ')).not.toMatch(/PNG or JPEG/);
    expect(out.missing).toEqual(['Picture 2 (gone.png) again: something went wrong on my side while opening it.']);
    expect(reported).toEqual([['opening picture 2 of submission #1', 'Download failed (503).']]);
    expect(out.problems).toEqual(["Picture 2 (gone.png) couldn't be opened: something went wrong on my side."]);
    // It leaves the submission, so the one sent instead is enough.
    const t = ticket(['ch66-bag-tooltip.jpg', 'gone.png', 'ch66-power.jpg']);
    const again = afterReading(t, await readTicket({ ...deps(), ...broken }, t));
    expect(again.pictures.map((p) => p.name)).toEqual(['ch66-bag-tooltip.jpg', 'ch66-power.jpg']);
    const resent = await readTicket({ ...deps(), ...broken }, { ...again, pictures: [...again.pictures, { url: 'ch66-card.jpg', name: 'gone.png', from: 'more' }] });
    expect(resent.missing).toEqual([]);
    // None could be opened: the submission closes, and the player hears that it wasn't their pictures.
    const none = await readTicket({ ...deps(), ...broken }, ticket(['gone.png']));
    expect(none.stop).toMatch(/went wrong on my side.*send them again/);
  });

  it('reports a screenshot that could not be saved on the disk', async () => {
    const reported: string[] = [];
    const notADir = join(mkdtempSync(join(tmpdir(), 'ogbot-')), 'file');
    writeFileSync(notADir, '');
    const out = await readTicket({ ...deps(fakeClaude(reading), new Store(), notADir), problem: (where: string) => void reported.push(where) }, ticket(['ch66-bag-tooltip.jpg']));
    expect(reported).toEqual(['opening picture 1 of submission #1']);
    expect(out.stop).toMatch(/went wrong on my side/);
  });

  it('asks for the enemy bag when only a battle screen came in', async () => {
    const out = await readTicket(deps(), ticket(['ch66-battle.jpg']));
    expect(out.missing.join(' ')).toMatch(/enemy bag/);
  });

  it('asks for the victory screen when none came in (the shop screen is not needed)', async () => {
    const out = await readTicket(deps(), ticket(['ch66-bag-tooltip.jpg', 'ch66-card.jpg']));
    expect(out.missing).toEqual([expect.stringMatching(/victory screen .*View Backpack/)]);
  });

  it('has no spending stop of its own (the cap is in the Anthropic dashboard), and stops when Claude declines', async () => {
    const store = new Store();
    store.addSpend('2026-12', 1000);
    expect((await readTicket(deps(fakeClaude(reading), store), ticket(['ch66-bag-tooltip.jpg']))).stop).toBeUndefined();
    expect((await readTicket(deps(fakeClaude(null, 'refusal')), ticket(['ch66-bag-tooltip.jpg']))).stop).toMatch(/declined/);
  });

  it('refuses an exact duplicate and warns about a 25-chapter twin', async () => {
    const store = new Store();
    store.finish(store.createSubmission('x', false, 0), [{ chapter: 66, wave: 1, name: 'A', hp: 1, power: 1, power_estimated: 0, code: 'M' }], []);
    expect((await readTicket(deps(fakeClaude(reading), store), ticket(['ch66-bag-tooltip.jpg']))).stop).toMatch(/already documented/);
    const s2 = new Store();
    s2.finish(s2.createSubmission('x', false, 0), [{ chapter: 41, wave: 1, name: 'A', hp: 1, power: 1, power_estimated: 0, code: 'M' }], []);
    const out = await readTicket(deps(fakeClaude(reading), s2), ticket(['ch66-bag-tooltip.jpg']));
    expect(out.stop).toBeUndefined();
    expect(out.problems.join(' ')).toMatch(/41-1/);
  });

  it('flags a round total that disagrees with config.yaml', async () => {
    const out = await readTicket(deps(fakeClaude({ ...reading, wave_total: 6 })), ticket(['ch66-bag-tooltip.jpg']));
    expect(out.flags.join(' ')).toMatch(/6 rounds; config.yaml says 12/);
  });

  it('gauntlet: 4 monsters on rounds 5-8, power of 1-3 estimated from the weapon catalogue', async () => {
    const store = new Store();
    store.finish(store.createSubmission('x', false, 0), [], [{ name: 'Snowball', damage: 100, power: 1000 }]);
    const mon = (name: string, power: string | null) => ({
      ...reading.monsters[0]!,
      name,
      power,
      bag: [{ item: `${name} Ball`, cells: ['A1'] }],
    });
    const g: Reading = {
      ...reading,
      wave: 5,
      monsters: [mon('One', null), mon('Two', null), mon('Three', null), mon('Four', '4K')],
      items: ['One', 'Two', 'Three', 'Four'].map((n, i) => ({ ...reading.items[0]!, name: `${n} Ball`, damage: `${(i + 1) * 100}` })),
    };
    // Teach the catalogue the per-monster weapons.
    for (const n of ['One', 'Two', 'Three']) store.finish(store.createSubmission('x', false, 0), [], [{ name: `${n} Ball`, damage: 100, power: 1000 }]);
    const out = await readTicket(deps(fakeClaude(g), store), ticket(['ch66-bag-tooltip.jpg'], { gauntlet: true, junk: null }));
    expect(out.built.map((b) => b.wave)).toEqual([5, 6, 7, 8]);
    expect(out.built.slice(0, 3).map((b) => [b.power, b.powerEstimated])).toEqual([[1000, true], [2000, true], [3000, true]]);
    expect(out.built[3]).toMatchObject({ power: 4000, powerEstimated: false });
    expect(out.built[3]!.name).toBe('Four');
    // Boss or not comes from the wave: wave 8 is a boss wave, 5-7 get no grade.
    expect(out.built.map((b) => decodeMonsterCode(b.code).monster?.grade)).toEqual([undefined, undefined, undefined, 'boss']);
  });

  it('saving a confirmed ticket documents its rounds and learns weapons from real power only', async () => {
    const store = new Store();
    const id = store.createSubmission('u', true, null);
    const out = await readTicket(deps(fakeClaude(reading), store), ticket(['ch66-bag-tooltip.jpg']));
    finishTicket(store, { ...ticket([]), id, gauntlet: true, cw: out.cw, reading: out.reading, built: [...out.built, { ...out.built[0]!, wave: 2, powerEstimated: true }] });
    expect(store.documented()).toEqual(new Set(['66-1', '66-2']));
    expect(store.weaponSamples()).toEqual([{ name: 'Snowball', damage: 85_400, power: 5_140_000 }]);
    expect(store.gauntlets()).toEqual([66]);
  });
});
