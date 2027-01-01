import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { encodeMonsterCode, emptyMonster } from '../../src/engine/saves/monsterCode';
import { HELP } from '../src/commands';
import { loadConfig } from '../src/config';
import { changeText, type CommandReply, loadTexts, pack, parseModButton, reviewButtons, reviewLine, runCommand, textModal, withoutReviewLines } from '../src/mod';
import { Store } from '../src/store';
import { DEFAULT_TEXTS, setOverrides, txt } from '../src/texts';
import { checkModal, ticketView } from '../src/ui';
import { newTicket } from '../src/session';

const cfg = loadConfig();
/** `run('text show', { name: 'ask.enemy' })` */
const run = (command: string, opts: Record<string, string> = {}, store = new Store(), exportNow: (() => Promise<{ count: number; pr?: number; url?: string }>) | null = null, retry: ((n: number, who: string) => Promise<string>) | null = null) =>
  runCommand({ name: command.split(' ')[0]!, sub: command.split(' ')[1] ?? null, opts }, { store, cfg, exportNow, who: 'mod1', now: () => 0, retry });
/** All the text of an answer (several messages joined). */
const all = (a: unknown) => (Array.isArray(a) ? a : [a]).map((x) => (typeof x === 'string' ? x : (x as CommandReply).content)).join('\n');

function frostfang() {
  const m = emptyMonster();
  m.name = 'Young Frostfang';
  m.grade = 'normal';
  m.hp = 45_840_000;
  m.combat_power = 5_140_000;
  m.custom_items = [{ name: 'Snowball', rarity: 'rare', shape: [{ x: 0, y: 0 }], dots: [], damage: 85_400, cooldown: 1.7, accuracy: 85, tags: ['weapon'], effect_text: 'On Hit: Inflict 7 Freeze\n\nFreeze: slower.', based_on: 'snowball' }];
  m.placements = [
    { item: { kind: 'custom', index: 0 }, x: 3, y: 1, rotation: 0, cells: [9] },
    { item: { kind: 'game', id: 'junk' }, x: 0, y: 4, rotation: 0, cells: [24] },
  ];
  return encodeMonsterCode(m);
}

afterEach(() => setOverrides({}));

describe('mod channel commands', () => {
  it('/usage shows the model, the one that last answered, and usage per month (no budget)', async () => {
    const store = new Store();
    expect(await run('usage', {}, store)).toMatch(/\*\*Model:\*\* `claude-sonnet-5-5`[\s\S]*no readings yet[\s\S]*- 1970-01: no readings/);
    store.addSpend('1969-12', 0.5); // from before token counts were kept
    store.addUsage('1970-01', { model: 'claude-sonnet-5-5', input: 6000, cacheRead: 0, cacheWrite: 2000, output: 1500 }, 0.04);
    store.addUsage('1970-01', { model: 'claude-sonnet-5-5', input: 6000, cacheRead: 2000, cacheWrite: 0, output: 1500 }, 0.03);
    const out = (await run('usage', {}, store)) as string;
    expect(out).toMatch(/Last reading answered by:\*\* `claude-sonnet-5-5`/);
    expect(out).toMatch(/- 1970-01: 2 readings · about \$0\.07 · input 16,000 tokens \(13% from cache\) · output 3,000\n- 1969-12: about \$0\.50 \(token counts/);
    expect(out).not.toMatch(/budget/);
  });

  it('/usage per day and per week: the last 30 days and 4 weeks', async () => {
    let t = Date.UTC(2026, 11, 13, 12);
    const store = new Store(':memory:', () => t);
    store.addUsage('2026-12', { model: 'claude-sonnet-5-5', input: 6000, cacheRead: 2000, cacheWrite: 0, output: 1500 }, 0.03);
    t = Date.UTC(2026, 11, 3, 12);
    store.addUsage('2026-12', { model: 'claude-sonnet-5-5', input: 8000, cacheRead: 0, cacheWrite: 2000, output: 1000 }, 0.04);
    t = Date.UTC(2026, 9, 1); // too old for both
    store.addUsage('2026-10', { model: 'claude-sonnet-5-5', input: 1, cacheRead: 0, cacheWrite: 0, output: 1 }, 9);
    const now = () => Date.UTC(2026, 11, 13, 20);
    const day = all(await runCommand({ name: 'usage', sub: null, opts: { per: 'day' } }, { store, cfg, exportNow: null, now }));
    expect(day).toMatch(/^\*\*Usage, last 30 days\*\* \(UTC days/);
    expect(day).toMatch(/- 12-13: 1 reading · about \$0\.03 · in 8K \(25% cache\) · out 2K\n- 12-12: no readings/);
    expect(day).toMatch(/- 12-03: 1 reading · about \$0\.04 · in 10K \(0% cache\) · out 1K/);
    expect(day).toMatch(/- 11-14: no readings\n\*\*Total:\*\* 2 readings · about \$0\.07/);
    expect(day.match(/^- /gm)).toHaveLength(30);
    const week = all(await runCommand({ name: 'usage', sub: null, opts: { per: 'week' } }, { store, cfg, exportNow: null, now }));
    expect(week).toMatch(/- 12-07 to 12-13: 1 reading · about \$0\.03[\s\S]*- 11-30 to 12-06: 1 reading · about \$0\.04[\s\S]*- 11-16 to 11-22: no readings\n\*\*Total:\*\* 2 readings · about \$0\.07/);
  });

  it('/help lists every command in one message', async () => {
    expect(await run('help')).toBe(HELP);
    for (const c of ['/pending', '/pr', '/text change', '/credit nobody', '/clear-suggestions']) expect(HELP).toContain(`\`${c}\`: `);
    expect(HELP.length).toBeLessThanOrEqual(2000);
  });

  it('/pending lists waiting and approved monsters', async () => {
    const store = new Store();
    const a = store.createSubmission('u', false, 0);
    store.finish(a, [{ chapter: 66, wave: 1, name: 'Young Frostfang', hp: 45_840_000, power: 5_140_000, power_estimated: 0, code: 'Mabcdefg' }], []);
    const b = store.createSubmission('u', false, 0);
    store.finish(b, [{ chapter: 67, wave: 2, name: 'Frost Wolf', hp: null, power: null, power_estimated: 0, code: 'Mabcdefg' }], []);
    store.review(b, 'approved', 'mod1');
    const out = all(await run('pending', {}, store));
    expect(out).toMatch(/Waiting for Approve \/ Reject \(1\)\*\*\n\*\*66-1 Young Frostfang\*\* · HP \? · Power \? · #1 by <@u>/);
    expect(out).toMatch(/Approved, not in a PR yet \(1\)\*\*\n\*\*67-2 Frost Wolf/);
    expect(out).toMatch(/`\/pr`/);
  });

  it('/pending shows each monster in full: stats, traits, bag, items, unclear text, test link', async () => {
    const store = new Store();
    const a = store.createSubmission('u7', false, 1);
    store.update(a, { state_json: JSON.stringify({ ...newTicket(a, 'u7', 'questions'), reading: { monsters: [{ name: 'Young Frostfang', traits: [{ name: 'Frost Aura', tooltip: null }] }] } }) });
    store.finish(a, [{ chapter: 66, wave: 1, name: 'Young Frostfang', hp: 45_840_000, power: 5_140_000, power_estimated: 0, code: frostfang() }], []);
    store.addUnclear(a, 'Snowball', 'On Hit: …', 'which enemy?');
    const out = all(await run('pending', {}, store));
    expect(out).toMatch(/\*\*66-1 Young Frostfang\*\* \(normal\) · HP 45.84M · Power 5.14M · #1 by <@u7> · \[test\]\(<https:\/\/og-hero-sim\.github\.io\/og-simulator\/#monster=T/);
    expect(out).toMatch(/Traits: Frost Aura/);
    expect(out).toMatch(/Bag: D2 Snowball · A5 junk/);
    expect(out).toMatch(/- Snowball \(rare, weapon\): 85.4K dmg · 1.7 s · 85% acc\. On Hit: Inflict 7 Freeze Freeze: slower\./);
    expect(out).toMatch(/📝 unclear: which enemy\? \(not explained yet\)/);
  });

  it('long answers are split into Discord-sized messages without cutting a monster', () => {
    const parts = pack(['a'.repeat(1500), 'b'.repeat(1500), 'c']);
    expect(parts).toEqual(['a'.repeat(1500), `${'b'.repeat(1500)}\nc`]);
    expect(pack(['x'.repeat(5000)])[0]!.length).toBe(1990);
  });

  it('/ticket shows a saved submission (answers, chat, screenshots) after its thread is gone', async () => {
    const store = new Store();
    const dir = mkdtempSync(join(tmpdir(), 'ogb-'));
    const file = join(dir, '1-bag.jpg');
    writeFileSync(file, 'x');
    const a = store.createSubmission('u7', false, 2);
    const t = { ...newTicket(a, 'u7', 'questions'), cw: { chapter: 66, wave: 1 }, junk: 2, pictures: [{ url: 'gone', name: 'bag.jpg', from: '', file }, { url: 'gone2', name: 'lost.jpg', from: '' }], step: { kind: 'cancelled', reason: 'the player cancelled' } };
    store.update(a, { state_json: JSON.stringify(t), status: 'cancelled' });
    store.logTicket(a, 'player', '66-1');
    store.logTicket(a, 'bot', 'Step 1: the enemy bag');
    expect(await run('ticket', { submission: 'frostfang' }, store)).toMatch(/Pick a submission from the list/);
    expect(await run('ticket', { submission: '9' }, store)).toBe('No submission #9.');
    const out = (await run('ticket', { submission: '1' }, store)) as (string | CommandReply)[];
    const text = all(out);
    expect(text).toMatch(/\*\*Submission #1\*\* by <@u7> · cancelled \(thread closed\)/);
    expect(text).toMatch(/Chapter and round: 66-1 · gauntlet: no · junk: 2/);
    expect(text).toMatch(/Screenshots: 2 sent, 1 saved on the server · cancelled: the player cancelled/);
    expect(text).toMatch(/> \*\*player:\*\* 66-1\n> \*\*bot:\*\* Step 1: the enemy bag/);
    expect(text).toMatch(/`\/retry` 1 /);
    expect((out.at(-1) as CommandReply).files).toEqual([file]);
  });

  it('/retry reads one or several submissions again', async () => {
    const asked: string[] = [];
    const retry = async (n: number, who: string) => (asked.push(`${n} ${who}`), `#${n}: read again, posted below.`);
    expect(await run('retry', { submissions: 'x' }, new Store(), null, retry)).toMatch(/like `12` or `12 13 14`/);
    expect(await run('retry', { submissions: '4 #5, 6' }, new Store(), null, retry)).toBe('#4: read again, posted below.\n#5: read again, posted below.\n#6: read again, posted below.');
    expect(asked).toEqual(['4 mod1', '5 mod1', '6 mod1']);
    expect(await run('retry', { submissions: '4' }, new Store())).toMatch(/needs the bot running/);
  });

  it('/approve and /reject work like the buttons', async () => {
    const store = new Store();
    const a = store.createSubmission('u', false, 0);
    store.finish(a, [{ chapter: 66, wave: 1, name: 'X', hp: null, power: null, power_estimated: 0, code: 'Mabcdefg' }], []);
    expect(await run('approve', { submission: 'x' }, store)).toMatch(/Pick a submission/);
    expect(await run('reject', { submission: '#1' }, store)).toMatch(/Rejected by mod1/);
    expect(store.documented().size).toBe(0);
    expect(await run('approve', { submission: '9' }, store)).toMatch(/no monsters that can change/);
  });

  it('/approve all approves every waiting monster and nothing else', async () => {
    const store = new Store();
    const add = (wave: number) => {
      const id = store.createSubmission('u', false, 0);
      store.finish(id, [{ chapter: 66, wave, name: `M${wave}`, hp: null, power: null, power_estimated: 0, code: 'Mabcdefg' }], []);
      return id;
    };
    const [a, b, rejected] = [add(1), add(2), add(3)];
    store.review(rejected, 'rejected', 'mod2');
    const said = await run('approve', { submission: 'all' }, store);
    expect([said].flat().join('\n')).toMatch(/mod1 approved 2 monsters[\s\S]*#1 66-1 M1\n- #2 66-2 M2$/);
    expect([a, b, rejected].map((id) => store.reviewOf(id))).toEqual(['approved', 'approved', 'rejected']);
    expect([await run('approve', { submission: 'all' }, store)].flat()).toEqual(['Nothing is waiting for Approve.']);
  });

  it('/pr forces a PR, or says GitHub is not set up', async () => {
    expect(await run('pr')).toMatch(/GITHUB_TOKEN/);
    expect(await run('pr', {}, new Store(), async () => ({ count: 0 }))).toMatch(/Nothing approved/);
    expect(await run('pr', {}, new Store(), async () => ({ count: 2 }))).toBe('2 monsters are on the way into the simulator.');
    expect(await run('pr', {}, new Store(), async () => Promise.reject(new Error('GitHub POST /pulls: 403')))).toMatch(/failed: GitHub POST \/pulls: 403/);
  });
});

describe('editing the texts', () => {
  it('lists, shows, changes and resets a text; players see the change at once', async () => {
    const store = new Store();
    expect(await run('texts', {}, store)).toMatch(/`ask.enemy`: Step by step: step 1/);
    expect(await run('text show', { name: 'ask.enemy' }, store)).toMatch(/Step 1: the enemy bag/);
    expect(changeText('ask.junk', 'How many junk items?\nType a number.', store)).toMatch(/Changed `ask.junk`/);
    const t = { ...newTicket(1, 'u', 'questions'), step: { kind: 'ask' as const, q: 'junk' as const } };
    expect(ticketView(t, cfg).content).toBe('How many junk items?\nType a number.');
    expect(await run('texts', {}, store)).toMatch(/`ask.junk` ✏️/);
    // The popup of /text change starts with the text players see now.
    expect(textModal('ask.junk')).toMatchObject({ custom_id: 'ogb:text:ask.junk', components: [{ component: { style: 2, value: 'How many junk items?\nType a number.' } }] });
    expect(textModal('popup.chapter.label')).toMatchObject({ components: [{ component: { style: 1, max_length: 45 } }] });
    expect(textModal('nope')).toMatch(/No text called/);
    // Saved: a restart keeps it.
    setOverrides({});
    loadTexts(store, () => {});
    expect(txt('ask.junk')).toBe('How many junk items?\nType a number.');
    expect(await run('text reset', { name: 'ask.junk' }, store)).toMatch(/back to the original/);
    expect(txt('ask.junk')).toBe(DEFAULT_TEXTS['ask.junk'].text);
  });

  it('keeps damaged saved texts under another key and logs it', () => {
    for (const damaged of ['{"ask.junk":"How ma', 'null']) {
      const store = new Store();
      const logs: string[] = [];
      store.set('texts', damaged);
      loadTexts(store, (m) => void logs.push(m));
      expect(txt('ask.junk')).toBe(DEFAULT_TEXTS['ask.junk'].text);
      expect(logs).toEqual([expect.stringMatching(/^The moderators' saved texts are damaged .*texts:damaged/)]);
      changeText('ask.junk', 'New text', store);
      expect(store.get('texts:damaged')).toBe(damaged);
    }
  });

  it('changes popup texts, within Discord limits', async () => {
    const store = new Store();
    expect(changeText('popup.chapter.label', 'Which round?', store)).toMatch(/Changed/);
    expect(checkModal('check').components[0]!.label).toBe('Which round?');
    expect(changeText('popup.chapter.label', 'x'.repeat(46), store)).toMatch(/Not changed. Too long: 46 characters, Discord allows 45/);
    expect(changeText('popup.chapter.hint', 'two\nlines', store)).toMatch(/one line/);
    expect(changeText('popup.chapter.hint', 'Like 12-3', store)).toMatch(/Changed/);
    expect(checkModal('check').components[0]!.description).toBe('Like 12-3');
    expect(changeText('nope', 'x', store)).toMatch(/No text called `nope`/);
    // Every default fits its own limit.
    for (const [k, d] of Object.entries(DEFAULT_TEXTS)) expect(d.text.length, k).toBeLessThanOrEqual(d.max);
  });
});

describe('review buttons', () => {
  it('Approve / Reject, then Undo; exported has none', () => {
    expect(reviewButtons(3, 'pending')[0]!.components.map((c) => [c.label, c.custom_id])).toEqual([
      ['Approve', 'ogb:mod:3:approve'],
      ['Reject', 'ogb:mod:3:reject'],
    ]);
    expect(reviewButtons(3, 'approved')[0]!.components.map((c) => c.label)).toEqual(['Undo']);
    expect(reviewButtons(3, 'exported')).toEqual([]);
    expect(parseModButton('ogb:mod:3:undo')).toEqual({ submission: 3, action: 'undo' });
    expect(parseModButton('ogb:t:3:done')).toBeNull();
  });

  it('keeps only the latest call under the note', () => {
    const note = `#1 **66-1** from <@u>\n${reviewLine('approve', 'mod1')}`;
    expect(withoutReviewLines(note)).toBe('#1 **66-1** from <@u>');
  });
});

describe('questions show the round, and gauntlet lines only for gauntlets', () => {
  const ask = (q: 'enemy' | 'power' | 'gauntlet' | 'chapter_wave', gauntlet: boolean | null) =>
    ticketView({ ...newTicket(1, 'u', 'questions'), cw: { chapter: 50, wave: 3 }, gauntlet, step: { kind: 'ask', q } }, cfg).content;

  it('heads every question with the chapter and round picked', () => {
    expect(ask('gauntlet', null)).toMatch(/^📍 \*\*Chapter 50, round 3\*\*\nIs this a \*\*gauntlet\*\*/);
    expect(ask('chapter_wave', null)).not.toMatch(/📍/);
  });

  it('step texts say only which screenshot to take, no reasons', () => {
    for (const q of ['enemy', 'power'] as const) expect(ask(q, false)).not.toMatch(/\b(because|so I|I need|this gives|helps)\b/i);
  });

  it('drops [gauntlet] lines unless gauntlet was ticked', () => {
    expect(ask('enemy', false)).not.toMatch(/gauntlet|4 monsters/i);
    expect(ask('power', false)).not.toMatch(/gauntlet|4th/i);
    expect(ask('enemy', true)).toMatch(/\(gauntlet\)\*?\*?[\s\S]*• All 4 monsters\./);
    expect(ask('power', true)).toMatch(/• After the 4th monster\./);
    expect(ask('enemy', true)).not.toMatch(/\[gauntlet\]/);
  });
});

describe('explaining unclear item text', () => {
  it('adds an Explain button, a popup with one box per unclear item, and puts the explanation in the data entry', async () => {
    const { explainModal, explainLine, parseExplainModal } = await import('../src/mod');
    const { toEntry } = await import('../src/export');
    const { encodeMonsterCode, emptyMonster } = await import('../../src/engine/saves/monsterCode');
    const store = new Store();
    const id = store.createSubmission('u', false, 0);
    const m = emptyMonster();
    m.name = 'Patrolman';
    m.custom_items = [{ name: 'Resonance Ring', shape: [{ x: 0, y: 0 }], dots: [], tags: [], effect_text: 'Start of Battle: Refunds 25% of cooldown.' }];
    m.placements = [{ item: { kind: 'custom', index: 0 }, x: 0, y: 0, rotation: 0, cells: [0] }];
    store.finish(id, [{ chapter: 39, wave: 1, name: 'Patrolman', hp: null, power: null, power_estimated: 0, code: encodeMonsterCode(m) }], []);
    store.addUnclear(id, 'Resonance Ring', 'Start of Battle: Refunds 25% of cooldown.', 'Which cooldown is refunded?');

    const notes = store.itemNotes(id);
    expect(reviewButtons(id, 'pending', notes.length).flatMap((r) => r.components).map((c) => c.label)).toEqual(['Approve', 'Reject', 'Explain unclear text (1)']);
    expect(reviewButtons(id, 'rejected', notes.length).flatMap((r) => r.components).map((c) => c.label)).toEqual(['Undo']);
    expect(explainLine(notes)).toBe('📝 Unclear item text explained: 0/1 (press Explain; it goes into the data PR)');
    const modal = explainModal(id, notes);
    expect(parseExplainModal(modal.custom_id)).toBe(id);
    expect(modal.components[0]).toMatchObject({ label: 'Resonance Ring', component: { type: 4, custom_id: 'x0', style: 2 } });
    expect(modal.components[0]!.description.length).toBeLessThanOrEqual(100);

    store.explain(id, 'Resonance Ring', 'Refunds 25% of every weapon cooldown once at battle start.', 'mod1');
    expect(explainLine(store.itemNotes(id))).toBe('📝 Unclear item text explained: 1/1');
    expect(explainModal(id, store.itemNotes(id)).components[0]!.component).toMatchObject({ value: 'Refunds 25% of every weapon cooldown once at battle start.' });
    store.review(id, 'approved', 'mod1');
    const e = toEntry(store.byReview('approved')[0]!, false, new Set(), store.itemNotes(id));
    expect(e.custom_items[0]).toMatchObject({ unclear: 'Which cooldown is refunded?', explanation: 'Refunds 25% of every weapon cooldown once at battle start. (moderator)' });
  });
});
