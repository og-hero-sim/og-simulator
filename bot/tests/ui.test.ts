import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { type Ticket, newTicket } from '../src/session';
import { existsSync } from 'node:fs';
import { reviewButtons } from '../src/mod';
import { ID, MAX_EMBED, PHONE_ROW, buttonRows, checkChapter, checkChapterWave, checkModal, listingView, modNote, parseTicketButton, ticketView } from '../src/ui';
import { newRun, runPlan } from '../src/session';

const cfg = loadConfig();

describe('Discord views', () => {
  it('the listing shows every chapter (no "…and more"): ranges for untouched chapters, missing rounds for the rest', () => {
    const v = listingView(cfg, new Set(['1-1', '1-2', '61-1']));
    const text = v.embeds!.map((e) => e.description).join('');
    expect(v.embeds![0]!.title).toBe(cfg.discord.listing_title);
    expect(text).toMatch(/3 of 2379\*\* rounds/);
    expect(text).toMatch(/No rounds yet:\*\* chapters 2-60, 62-225/);
    expect(text).toMatch(/\*\*1\*\*: 3-6 · \*\*61\*\*: 2-12/);
    expect(text).not.toMatch(/more/);
    expect(v.embeds!.every((e) => e.description.length <= MAX_EMBED)).toBe(true);
    expect(v.components.flatMap((r) => r.components).map((b) => b.custom_id)).toEqual([ID.steps, ID.chapter, ID.check]);
  });

  it('only merged rounds count as documented; sent ones show as waiting for review', () => {
    const v = listingView(cfg, new Set(['61-1']), new Set(['66-1', '66-2']));
    const text = v.embeds!.map((e) => e.description).join('');
    expect(text).toMatch(/1 of 2379\*\* rounds documented/);
    expect(text).toMatch(/\*\*61\*\*: 2-12 · \*\*66\*\*: 3-12/);
    expect(text).toMatch(/\*\*Sent, waiting for review\*\* \(don't send these\):\n\*\*66\*\*: 1-2$/);
    expect(checkChapterWave(cfg, '66-1', new Set(), new Set(['66-1']))).toMatchObject({ ok: false, text: 'Chapter 66-1 was already sent and is waiting for review. Thank you anyway! Pick another one.' });
    expect(checkChapterWave(cfg, '66-1', new Set(['66-1']), new Set())).toMatchObject({ ok: false, text: /already documented/ });
  });

  it('a nearly full listing with every chapter half done still fits', () => {
    const doc = new Set<string>();
    for (let c = 1; c <= 225; c++) for (let w = 1; w <= 12; w += 2) doc.add(`${c}-${w}`);
    const v = listingView(cfg, doc);
    expect(v.embeds!.length).toBeLessThanOrEqual(10);
    expect(v.embeds!.every((e) => e.description.length <= MAX_EMBED)).toBe(true);
    expect(v.embeds!.map((e) => e.description).join('')).toMatch(/\*\*225\*\*: 2, 4/);
  });

  it('checks a round before any pictures: unknown, duplicate, twin, impossible', () => {
    const doc = new Set(['41-1', '66-2']);
    expect(checkChapterWave(cfg, '66-3', doc)).toMatchObject({ ok: true, text: /isn't documented yet\. Go ahead/ });
    expect(checkChapterWave(cfg, '66-2', doc)).toMatchObject({ ok: false, text: /already documented/ });
    expect(checkChapterWave(cfg, '66-1', doc)).toMatchObject({ ok: true, text: /41-1 \(same monsters/ });
    expect(checkChapterWave(cfg, '10-7', doc)).toMatchObject({ ok: false, text: /^\*\*10-7 does not exist\.\*\* Chapter 10 \(a boss rush chapter\) only has 5 rounds, 1 to 5\.\nNone of its rounds/ });
    expect(checkChapterWave(cfg, '66-13', doc).text).toMatch(/66-13 does not exist[\s\S]*Still missing: round 1, 3-12\./);
    expect(checkChapterWave(cfg, '1-7', doc).text).toMatch(/a short intro chapter\) only has 6 rounds/);
    expect(checkChapterWave(cfg, '300-1', doc).text).toBe('**Chapter 300 does not exist.** Chapters go from 1 to 225.');
    expect(checkChapterWave(cfg, 'hi', doc)).toMatchObject({ ok: false, cw: null });
    expect(checkModal('steps').custom_id).toBe(ID.checkModal('steps'));
  });

  it('checks a whole chapter: says how many rounds are still needed', () => {
    const taken = new Set(['66-1', '66-6']);
    expect(checkChapter(cfg, '66', taken)).toMatchObject({ ok: true, chapter: 66, waves: 12, text: /Chapter 66: 10 of 12 rounds still needed/ });
    expect(checkChapter(cfg, '66-1', taken)).toMatchObject({ ok: false, text: /just the chapter number/ });
    expect(checkChapter(cfg, '300', taken).text).toMatch(/Chapter 300 does not exist/);
    const all = new Set(Array.from({ length: 12 }, (_, i) => `67-${i + 1}`));
    expect(checkChapter(cfg, '67', all)).toMatchObject({ ok: false, text: /already documented or waiting for review/ });
    expect(checkModal('chapter').title).toBe('Submit a full chapter');
  });

  it('a full chapter run says loudly when it jumps over a known round, and lists the known rounds at the end', () => {
    const plans = { normal: runPlan(66, 8, false, 4, (w) => w === 1 || w === 6), gauntlet: runPlan(66, 8, true, 4, () => false) };
    let t = newRun(newTicket(1, 'u', 'questions'), 66, plans);
    expect(ticketView(t, cfg).content).toMatch(/Chapter 66\*\* \(full chapter\)/);
    t = { ...t, gauntlet: false, answered: [...t.answered, 'gauntlet'], run: { ...t.run!, ...plans.normal, planned: true }, step: { kind: 'ask', q: 'batch' } };
    const first = ticketView(t, cfg);
    expect(first.content).toMatch(/Chapter 66 · round 2\*\* \(1 of 6\)/);
    expect(first.content).toMatch(/We start at round 2\.\*\* Round 1 is already documented/);
    expect(first.components.flatMap((r) => r.components).map((c) => c.label)).toEqual(['Next', 'Skip this round', 'Redo', 'Cancel']);
    const batch = (wave: number) => ({ wave, pictures: [{ url: 'u', name: 'n', from: 'batch' }], junk: null });
    t = { ...t, run: { ...t.run!, batches: [2, 3, 4, 5].map(batch) } };
    const jump = ticketView(t, cfg).content;
    expect(jump).toMatch(/Heads up: we just jumped from round 5 to round 7\.\*\* Round 6 is already documented, so skip it\. Send \*\*round 7\*\* now/);
    t = { ...t, run: { ...t.run!, batches: [...[2, 3, 4, 5, 7].map(batch), { wave: 8, pictures: [], junk: null }] }, step: { kind: 'ask', q: 'extra' } };
    const end = ticketView(t, cfg);
    expect(end.content).toMatch(/You sent: round 2, round 3, round 4, round 5, round 7\./);
    expect(end.content).toMatch(/You skipped: round 8\./);
    expect(end.content).toMatch(/Already documented, so I did not ask for them: rounds 1, 6\.\*\*/);
    expect(end.components.flatMap((r) => r.components).map((c) => c.label)).toEqual(['Send all', 'Add another round', 'Redo last round', 'Cancel']);
  });

  it('step by step shows an example screenshot with each picture question; quick mode does not', () => {
    const t: Ticket = { ...newTicket(3, 'u', 'questions'), cw: { chapter: 66, wave: 1 } };
    // One example per modifier and per item, so it's obvious each needs its own screenshot (owner).
    for (const [q, count, caption] of [['enemy', 2, /one screenshot per modifier/], ['cards', 4, /one screenshot per item/], ['power', 1, /Example below/]] as const) {
      const v = ticketView({ ...t, step: { kind: 'ask', q } }, cfg);
      expect(v.files, q).toHaveLength(count);
      expect(v.files!.every((f) => existsSync(f.attachment))).toBe(true);
      expect(new Set(v.files!.map((f) => f.name)).size).toBe(count);
      expect(v.content).toMatch(caption);
    }
    expect(ticketView({ ...t, step: { kind: 'ask', q: 'junk' } }, cfg).files).toBeUndefined();
    expect(ticketView({ ...t, mode: 'quick', step: { kind: 'ask', q: 'all' } }, cfg).files).toBeUndefined();
  });

  it('quick mode shows one outline with every screenshot to send', () => {
    const t: Ticket = { ...newTicket(3, 'u', 'quick'), cw: { chapter: 66, wave: 1 }, step: { kind: 'ask', q: 'all' } };
    const v = ticketView(t, cfg);
    expect(v.content).toMatch(/junk 2/);
    expect(v.components[0]!.components.map((c) => c.label)).toEqual(['Done', 'Redo', 'Cancel']);
  });

  it('no row of buttons is wider than a phone, so none is cut to "D..."', () => {
    const t = { ...newTicket(3, 'u', 'questions'), cw: { chapter: 66, wave: 1 } };
    const enemy = ticketView({ ...t, step: { kind: 'ask', q: 'enemy' } }, cfg).components;
    // The row on the owner's screenshot.
    expect(enemy.map((r) => r.components.map((b) => b.label))).toEqual([['Done', "I know what I'm doing"], ['Redo', 'Cancel']]);
    const run = { ...newRun(t, 66, { normal: runPlan(66, 12, false, 4, () => false), gauntlet: runPlan(66, 12, true, 4, () => false) }), gauntlet: false };
    run.run = { ...run.run!, ...run.run!.plans.normal, planned: true };
    const steps = (['gauntlet', 'enemy', 'cards', 'power', 'junk', 'more', 'chapter_wave', 'fix', 'all'] as const).map((q) => ({ ...t, step: { kind: 'ask' as const, q } }));
    const views = [
      listingView(cfg, new Set()).components,
      ...steps.map((x) => ticketView(x, cfg).components),
      ...(['batch', 'extra'] as const).map((q) => ticketView({ ...run, step: { kind: 'ask', q } }, cfg).components),
      ticketView({ ...t, step: { kind: 'confirm' } }, cfg).components,
      reviewButtons(3, 'pending', 2),
      reviewButtons(3, 'approved', 2),
    ];
    for (const rows of views) {
      expect(rows.length).toBeLessThanOrEqual(5);
      for (const r of rows) expect(r.components.reduce((n, b) => n + b.label.length + 4, 0), r.components.map((b) => b.label).join(' | ')).toBeLessThanOrEqual(PHONE_ROW);
    }
    expect(buttonRows(...Array.from({ length: 6 }, () => ({ label: 'A' }))).map((r) => r.components.length)).toEqual([5, 1]);
  });

  it('ticket buttons carry the ticket id', () => {
    expect(parseTicketButton(ID.ticket(12, 'done'))).toEqual({ id: 12, action: 'done' });
    expect(parseTicketButton('other')).toBeNull();
  });

  it('each step shows its question and buttons; step by step offers quick mode', () => {
    const t = newTicket(3, 'u', 'questions');
    expect(ticketView({ ...t, step: { kind: 'ask', q: 'gauntlet' } }, cfg).components.flatMap((r) => r.components).map((b) => b.label)).toEqual(['Yes', 'No', "I know what I'm doing", 'Cancel']);
    const cards = ticketView({ ...t, step: { kind: 'ask', q: 'cards' } }, cfg);
    expect(cards.components.flatMap((r) => r.components).map((b) => b.label)).toEqual(['Done', 'No items', 'Redo', 'Cancel']);
    const more = ticketView({ ...t, step: { kind: 'ask', q: 'more', detail: ['Send the card for Snowball.'] } }, cfg);
    expect(more.content).toMatch(/- Send the card for Snowball/);
  });

  it('the summary shows each monster with a test link; the mod note shows flags', () => {
    const t: Ticket = {
      ...newTicket(3, 'u', 'questions'),
      step: { kind: 'confirm' },
      cw: { chapter: 66, wave: 1 },
      built: [{ wave: 1, name: 'Young Frostfang', hp: 45_840_000, power: 5_140_000, powerEstimated: true, code: 'Mx', link: 'https://x.test/#monster=Mx' }],
      problems: ['No combat power'],
    };
    const v = ticketView(t, cfg);
    expect(v.content).toMatch(/Round 1: \*\*Young Frostfang\*\* · HP 45\.8\d?M · Power 5\.14M \(estimated\)/);
    expect(v.content).toMatch(/<https:\/\/x\.test\/#monster=Mx>/);
    expect(v.components.flatMap((r) => r.components).map((b) => b.label)).toEqual(['Looks right', 'Something is wrong', 'Cancel']);
    expect(modNote(t, 'someone', ['maybe "Snowball"?'])).toMatch(/🔎 maybe/);
  });
});
