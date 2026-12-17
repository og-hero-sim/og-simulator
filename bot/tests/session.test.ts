import { describe, expect, it } from 'vitest';
import { parseChapterWave } from '../src/chapters';
import { EMPTY_READING } from './helpers';
import { type Input, type Ticket, afterReading, currentBatch, handle, junkFrom, newRun, newTicket, runPlan, wavesCovered } from '../src/session';

const pic = (n: number) => ({ url: `https://cdn.test/${n}.png`, name: `${n}.png`, from: '' });
const step = (t: Ticket, ...inputs: Input[]) => inputs.reduce((acc, i) => handle(acc, i, parseChapterWave).ticket, t);

describe('a submission, question by question', () => {
  it('asks chapter-wave → gauntlet → enemy → cards → power → junk, then reads', () => {
    let t = newTicket(1, 'u', 'questions');
    expect(t.step).toEqual({ kind: 'ask', q: 'chapter_wave' });
    // A documented chapter-wave is refused before any picture is asked for.
    const dup = handle(t, { kind: 'text', text: '66-1' }, parseChapterWave, (cw) => (cw.chapter === 66 ? 'Chapter 66-1 is already documented.' : null));
    expect(dup.reply).toMatch(/already documented\. Type another one/);
    expect(dup.ticket.step).toEqual({ kind: 'ask', q: 'chapter_wave' });
    t = step(t, { kind: 'text', text: '67-1' });
    expect(t.cw).toEqual({ chapter: 67, wave: 1 });
    expect(t.step).toEqual({ kind: 'ask', q: 'gauntlet' });
    t = step(t, { kind: 'button', id: 'no' });
    expect(t.step).toMatchObject({ q: 'enemy' });
    // Done with no picture is refused for the enemy screens.
    const r = handle(t, { kind: 'button', id: 'done' }, parseChapterWave);
    expect(r.reply).toMatch(/Send the enemy bag first/);
    t = step(t, { kind: 'pictures', pictures: [pic(1)] }, { kind: 'pictures', pictures: [pic(2)] }, { kind: 'button', id: 'done' });
    expect(t.pictures.map((p) => p.from)).toEqual(['enemy', 'enemy']);
    t = step(t, { kind: 'pictures', pictures: [pic(3)] }, { kind: 'button', id: 'done' });
    expect(t.step).toMatchObject({ q: 'power' });
    // The victory screen can't be skipped (it replaces the shop screen: chapter, wave and power).
    expect(step(t, { kind: 'button', id: 'skip' }).step).toMatchObject({ q: 'power' });
    expect(handle(t, { kind: 'button', id: 'done' }, parseChapterWave).reply).toMatch(/View Backpack/);
    t = step(t, { kind: 'pictures', pictures: [pic(4)] }, { kind: 'button', id: 'done' });
    expect(t.step).toMatchObject({ q: 'junk' });
    expect(handle(t, { kind: 'text', text: 'lots' }, parseChapterWave).reply).toMatch(/number of junk/);
    t = step(t, { kind: 'text', text: '1 junk' });
    expect(t.junk).toBe(1);
    expect(t.step).toEqual({ kind: 'reading' });
    expect(t.pictures).toHaveLength(4);
    expect(handle(t, { kind: 'text', text: 'hi' }, parseChapterWave).reply).toMatch(/still working/);
  });

  it('"I know what I\'m doing": one outline, all screenshots in one batch, junk typed along', () => {
    let t = step(newTicket(1, 'u', 'questions'), { kind: 'text', text: '67-1' }, { kind: 'button', id: 'no' }, { kind: 'pictures', pictures: [pic(1)] });
    expect(t.step).toMatchObject({ q: 'enemy' });
    t = step(t, { kind: 'button', id: 'quick' });
    expect(t.mode).toBe('quick');
    expect(t.step).toMatchObject({ q: 'all' });
    expect(t.pictures).toHaveLength(1); // the picture sent before switching stays
    t = step(t, { kind: 'pictures', pictures: [pic(2), pic(3)] }, { kind: 'text', text: 'junk 2' });
    expect(t.junk).toBe(2);
    t = step(t, { kind: 'pictures', pictures: [pic(4)] }, { kind: 'button', id: 'done' });
    expect(t.step).toEqual({ kind: 'reading' });
    expect(t.pictures).toHaveLength(4);
    // Without the junk count, it is asked after the batch.
    let u = step(newTicket(2, 'u', 'questions'), { kind: 'text', text: '67-2' }, { kind: 'button', id: 'quick' });
    expect(u.step).toMatchObject({ q: 'gauntlet' });
    u = step(u, { kind: 'button', id: 'no' });
    expect(handle(u, { kind: 'button', id: 'done' }, parseChapterWave).reply).toMatch(/screenshots first/);
    u = step(u, { kind: 'pictures', pictures: [pic(1)] }, { kind: 'button', id: 'done' });
    expect(u.step).toMatchObject({ q: 'junk' });
  });

  it('reads the junk count in any order', () => {
    expect(junkFrom('junk 2')).toBe(2);
    expect(junkFrom('2 junk')).toBe(2);
    expect(junkFrom('0')).toBe(0);
    expect(junkFrom('lots')).toBeNull();
  });

  it('"Redo" throws away the screenshots just sent, or goes back one step', () => {
    let t = step(newTicket(1, 'u', 'questions'), { kind: 'text', text: '67-1' }, { kind: 'button', id: 'no' });
    expect(handle(t, { kind: 'button', id: 'redo' }, parseChapterWave).reply).toMatch(/Nothing to redo yet/);
    const got = handle(t, { kind: 'pictures', pictures: [pic(1), pic(2)] }, parseChapterWave);
    expect(got.reply).toMatch(/Wrong one\? Press \*\*Redo\*\*/);
    const r = handle(got.ticket, { kind: 'button', id: 'redo' }, parseChapterWave);
    expect(r.reply).toMatch(/Removed the 2 screenshots you just sent/);
    expect(r.ticket.pending).toEqual([]);
    t = step(r.ticket, { kind: 'pictures', pictures: [pic(3)] }, { kind: 'button', id: 'done' }, { kind: 'pictures', pictures: [pic(4)] }, { kind: 'button', id: 'done' });
    expect(t.step).toMatchObject({ q: 'power' });
    // Nothing sent for this step yet: back to the item screenshots, which are thrown away.
    t = step(t, { kind: 'button', id: 'redo' });
    expect(t.step).toMatchObject({ q: 'cards' });
    expect(t.pictures.map((p) => p.url)).toEqual([pic(3).url]);
    t = step(t, { kind: 'pictures', pictures: [pic(5)] }, { kind: 'button', id: 'done' });
    expect(t.step).toMatchObject({ q: 'power' });
    // A wrong victory screen, noticed at the junk question.
    t = step(t, { kind: 'pictures', pictures: [pic(6)] }, { kind: 'button', id: 'done' });
    expect(t.step).toMatchObject({ q: 'junk' });
    t = step(t, { kind: 'button', id: 'redo' });
    expect(t.step).toMatchObject({ q: 'power' });
    expect(t.pictures.map((p) => p.url)).toEqual([pic(3).url, pic(5).url]);
    // Quick mode: back to the one batch.
    let q = step(newTicket(2, 'u', 'quick'), { kind: 'text', text: '67-2' }, { kind: 'button', id: 'no' }, { kind: 'pictures', pictures: [pic(1)] }, { kind: 'button', id: 'done' });
    expect(q.step).toMatchObject({ q: 'junk' });
    q = step(q, { kind: 'button', id: 'redo' });
    expect(q.step).toMatchObject({ q: 'all' });
    expect(q.pictures).toEqual([]);
  });

  it('"Redo" in a full chapter run goes back one wave', () => {
    let t = newRun(newTicket(1, 'u', 'questions'), 66, { normal: { todo: [1, 2], known: [] }, gauntlet: { todo: [1], known: [] } });
    t = step(t, { kind: 'button', id: 'no' }, { kind: 'pictures', pictures: [pic(1)] }, { kind: 'text', text: 'junk 1' }, { kind: 'button', id: 'done' });
    expect(currentBatch(t).wave).toBe(2);
    t = step(t, { kind: 'button', id: 'redo' });
    expect(currentBatch(t).wave).toBe(1);
    expect(t.run!.batches).toEqual([]);
    t = step(t, { kind: 'pictures', pictures: [pic(2)] }, { kind: 'button', id: 'done' }, { kind: 'pictures', pictures: [pic(3)] }, { kind: 'button', id: 'done' });
    expect(t.step).toMatchObject({ q: 'extra' });
    t = step(t, { kind: 'button', id: 'redo' }); // "Redo last wave" on the final check
    expect(currentBatch(t).wave).toBe(2);
    expect(t.run!.batches.map((b) => b.pictures[0]!.url)).toEqual([pic(2).url]);
  });

  it('"Cancel" asks first, at any point; "No, keep going" changes nothing', () => {
    const t = step(newTicket(1, 'u', 'questions'), { kind: 'text', text: '67-1' });
    const asked = handle(t, { kind: 'button', id: 'cancel' }, parseChapterWave);
    expect(asked).toMatchObject({ reply: expect.stringMatching(/Close this submission\?/), ask: 'close' });
    expect(asked.ticket).toEqual(t);
    expect(step(t, { kind: 'button', id: 'keep' })).toEqual(t);
    expect(step(t, { kind: 'button', id: 'close' }).step.kind).toBe('cancelled');
    const reading: Ticket = { ...t, step: { kind: 'reading' } };
    expect(handle(reading, { kind: 'button', id: 'cancel' }, parseChapterWave).ask).toBe('close');
    expect(step(reading, { kind: 'button', id: 'close' }).step.kind).toBe('cancelled');
    expect(handle({ ...t, step: { kind: 'done' } }, { kind: 'button', id: 'close' }, parseChapterWave).reply).toMatch(/already closed/);
  });

  it('plans a full chapter: every wave not known; a gauntlet asks per burst', () => {
    const known = new Set([3, 6]);
    expect(runPlan(66, 12, false, 4, (w) => known.has(w))).toEqual({ todo: [1, 2, 4, 5, 7, 8, 9, 10, 11, 12], known: [3, 6] });
    expect(runPlan(66, 12, true, 4, (w) => [1, 2, 3, 4].includes(w))).toEqual({ todo: [5, 9], known: [1, 2, 3, 4] });
    expect(runPlan(66, 12, true, 4, (w) => w === 2)).toEqual({ todo: [1, 5, 9], known: [2] });
  });

  it('a full chapter run: gauntlet first, a batch per missing wave, skip, extra wave, then Send all', () => {
    const plans = { normal: runPlan(66, 8, false, 4, (w) => w === 6), gauntlet: runPlan(66, 8, true, 4, () => false) };
    let t = newRun(newTicket(1, 'u', 'questions'), 66, plans);
    expect(t.mode).toBe('chapter');
    expect(t.step).toMatchObject({ q: 'gauntlet' });
    t = step(t, { kind: 'button', id: 'no' });
    expect(t.run!.todo).toEqual([1, 2, 3, 4, 5, 7, 8]);
    expect(currentBatch(t)).toMatchObject({ wave: 1, index: 1, of: 7 });
    expect(handle(t, { kind: 'button', id: 'done' }, parseChapterWave).reply).toMatch(/Skip this wave/);
    t = step(t, { kind: 'pictures', pictures: [pic(1)] }, { kind: 'text', text: '1 junk' }, { kind: 'button', id: 'done' });
    expect(t.run!.batches[0]).toEqual({ wave: 1, pictures: [{ ...pic(1), from: 'batch' }], junk: 1 });
    t = step(t, { kind: 'button', id: 'skip' }); // wave 2 skipped
    for (let i = 3; i <= 5; i++) t = step(t, { kind: 'pictures', pictures: [pic(i)] }, { kind: 'button', id: 'done' });
    expect(currentBatch(t)).toMatchObject({ wave: 7, previous: 5 });
    t = step(t, { kind: 'pictures', pictures: [pic(7)] }, { kind: 'button', id: 'done' }, { kind: 'pictures', pictures: [pic(8)] }, { kind: 'button', id: 'done' });
    expect(t.step).toMatchObject({ q: 'extra' });
    // An extra wave, then Send all.
    t = step(t, { kind: 'button', id: 'more' });
    expect(t.step).toMatchObject({ q: 'batch', detail: ['extra'] });
    t = step(t, { kind: 'pictures', pictures: [pic(9)] }, { kind: 'button', id: 'done' });
    expect(t.step).toMatchObject({ q: 'extra' });
    expect(t.run!.batches.at(-1)).toMatchObject({ wave: null });
    expect(t.run!.batches.map((b) => b.wave)).toEqual([1, 2, 3, 4, 5, 7, 8, null]);
    expect(t.run!.batches[1]!.pictures).toEqual([]);
    expect(step(t, { kind: 'button', id: 'confirm' }).step).toEqual({ kind: 'reading' });
  });

  it('a full chapter run with nothing sent can only be cancelled', () => {
    let t = newRun(newTicket(1, 'u', 'questions'), 66, { normal: { todo: [1], known: [] }, gauntlet: { todo: [1], known: [] } });
    t = step(t, { kind: 'button', id: 'no' }, { kind: 'button', id: 'skip' });
    expect(t.step).toMatchObject({ q: 'extra' });
    expect(handle(t, { kind: 'button', id: 'confirm' }, parseChapterWave).reply).toMatch(/nothing to send/);
  });

  it('a wave of a chapter run takes its wave from the victory screen', () => {
    const t: Ticket = { ...newTicket(2, 'u', 'quick'), cw: { chapter: 66, wave: 6 }, waveFromScreenshot: true, step: { kind: 'reading' } };
    const res = { cw: { chapter: 66, wave: 7 }, missing: [], reading: EMPTY_READING, built: [], problems: [] };
    expect(afterReading(t, res).cw).toEqual({ chapter: 66, wave: 7 });
    expect(afterReading({ ...t, waveFromScreenshot: false }, res).cw).toEqual({ chapter: 66, wave: 6 });
  });

  it('after a reading: asks for what is missing (twice at most), then the chapter-wave, then confirms', () => {
    let t: Ticket = { ...newTicket(1, 'u', 'questions'), step: { kind: 'reading' } };
    const res = { cw: null, missing: ['Send a screenshot of Snowball.'], reading: EMPTY_READING, built: [], problems: [] };
    t = afterReading(t, res);
    expect(t.step).toEqual({ kind: 'ask', q: 'more', detail: ['Send a screenshot of Snowball.'] });
    t = step(t, { kind: 'pictures', pictures: [pic(9)] }, { kind: 'button', id: 'done' });
    expect(t.step.kind).toBe('reading');
    t = afterReading(t, res);
    t = step(t, { kind: 'button', id: 'skip' });
    t = afterReading(t, res); // third time: stop asking
    expect(t.step).toMatchObject({ q: 'chapter_wave' });
    t = step(t, { kind: 'text', text: '66-1' });
    expect(t.cw).toEqual({ chapter: 66, wave: 1 });
    t = afterReading(t, { ...res, missing: [] });
    expect(t.step.kind).toBe('confirm');
    expect(step(t, { kind: 'button', id: 'confirm' }).step.kind).toBe('done');
  });

  it('"Something is wrong" takes notes and pictures, then reads again', () => {
    let t: Ticket = { ...newTicket(1, 'u', 'questions'), step: { kind: 'confirm' } };
    t = step(t, { kind: 'button', id: 'wrong' }, { kind: 'text', text: 'HP is 45.8M' }, { kind: 'pictures', pictures: [pic(5)] }, { kind: 'button', id: 'done' });
    expect(t.notes).toEqual(['HP is 45.8M']);
    expect(t.pictures).toHaveLength(1);
    expect(t.step.kind).toBe('reading');
  });

  it('a gauntlet covers the 4 waves of its burst', () => {
    expect(wavesCovered({ chapter: 38, wave: 6 }, 4, true, 4)).toEqual([5, 6, 7, 8]);
    expect(wavesCovered({ chapter: 38, wave: 6 }, 1, false, 4)).toEqual([6]);
  });
});
