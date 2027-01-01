/**
 * One submission ("ticket"): which question comes next, what an answer changes. Pure (no Discord, no network) so
 * the whole conversation can be tested. The ticket is saved as JSON in the submissions table after every step.
 */
import type { ChapterWave } from './chapters';
import type { Reading } from './extract';

type QuestionId = 'gauntlet' | 'enemy' | 'cards' | 'power' | 'junk' | 'more' | 'chapter_wave' | 'fix' | 'all' | 'batch' | 'extra';

/** A full chapter sent at once ("Submit a full chapter"): one batch of screenshots per missing wave. */
interface ChapterRun {
  chapter: number;
  /** First wave of each batch to ask for, in order (gauntlet: the first wave of each burst). */
  todo: number[];
  /** Waves already documented or waiting for review when the run started (not asked for). */
  known: number[];
  /** What the player sent: `wave` null = an extra batch, its wave read from the victory screen. */
  batches: { wave: number | null; pictures: Picture[]; junk: number | null }[];
  /** Submissions made from the batches by "Send all", read one after the other. */
  children: number[];
  /** Both plans, made when the run starts; the gauntlet answer picks one. */
  plans: { normal: { todo: number[]; known: number[] }; gauntlet: { todo: number[]; known: number[] } };
  planned: boolean;
}

export interface Picture {
  url: string;
  name: string;
  /** The question it was sent for; the bot sorts screens itself anyway. */
  from: string;
  /** The copy on the server, saved as soon as it arrived (Discord deletes it with the thread). */
  file?: string;
}

export interface BuiltSummary {
  wave: number;
  name: string;
  hp: number | null;
  power: number | null;
  powerEstimated: boolean;
  code: string;
  link: string;
}

export type Step =
  | { kind: 'ask'; q: QuestionId; detail?: string[] }
  | { kind: 'reading' }
  | { kind: 'confirm' }
  | { kind: 'done' }
  | { kind: 'cancelled'; reason: string };

export interface Ticket {
  id: number;
  userId: string;
  /** quick = "I know what I'm doing": one outline, every screenshot at once. chapter = a full chapter run. */
  mode: 'questions' | 'quick' | 'chapter';
  gauntlet: boolean | null;
  junk: number | null;
  pictures: Picture[];
  /** Questions the player has answered (or skipped). */
  answered: QuestionId[];
  /** Pictures that came in since the question was asked (for "Done" buttons). */
  pending: Picture[];
  step: Step;
  cw: ChapterWave | null;
  /** What the player told the bot is wrong, passed to the next reading. */
  notes: string[];
  /** How many times the bot has asked for more pictures after a reading. */
  rounds: number;
  reading?: Reading;
  built?: BuiltSummary[];
  /** Messages for the player about the reading (shown with the summary). */
  problems?: string[];
  /** Full chapter runs only. */
  run?: ChapterRun;
  /** A wave of a full chapter run: the run's submission. */
  parent?: number;
  /** Take the wave from the victory screen when it disagrees (batches of a full chapter run can be in the wrong slot). */
  waveFromScreenshot?: boolean;
}

const MAX_ROUNDS = 2;

export function newTicket(id: number, userId: string, mode: Ticket['mode']): Ticket {
  return { id, userId, mode, gauntlet: null, junk: null, pictures: [], answered: [], pending: [], step: { kind: 'ask', q: 'chapter_wave' }, cw: null, notes: [], rounds: 0 };
}

/** Chapter-wave first (owner): a duplicate is caught before anyone sends pictures or pays for a reading. */
const ORDER: QuestionId[] = ['chapter_wave', 'gauntlet', 'enemy', 'cards', 'power', 'junk'];
/** Quick mode: the three picture steps become one. */
const QUICK_ORDER: QuestionId[] = ['chapter_wave', 'gauntlet', 'all', 'junk'];
const PICTURE_STEPS: QuestionId[] = ['enemy', 'cards', 'power'];

/** Moves to the first open question, or to reading when every question is answered. */
export function advance(t: Ticket): Ticket {
  if (t.mode === 'chapter') return advanceRun(t);
  const order = t.mode === 'quick' ? QUICK_ORDER : ORDER;
  const q = order.find((x) => !t.answered.includes(x) && !(x === 'all' && PICTURE_STEPS.every((p) => t.answered.includes(p))));
  if (q) return { ...t, step: { kind: 'ask', q }, pending: [] };
  return { ...t, step: { kind: 'reading' }, pending: [] };
}

export type Input =
  | { kind: 'pictures'; pictures: Picture[] }
  | { kind: 'text'; text: string }
  | { kind: 'button'; id: 'yes' | 'no' | 'done' | 'skip' | 'confirm' | 'wrong' | 'cancel' | 'close' | 'keep' | 'quick' | 'more' | 'redo' };

/** "junk 2", "2 junk", or a bare number: the junk count typed with the screenshots. */
export function junkFrom(text: string): number | null {
  const m = /^\s*(?:junk\s*[:=]?\s*)?(\d{1,2})(?:\s*junk(?:\s*items?)?)?\s*$/i.exec(text);
  return m ? Number(m[1]) : null;
}

/** Full chapter run: the batch being asked for, the extra-wave check, or "Send all". */
function advanceRun(t: Ticket): Ticket {
  const run = t.run!;
  if (!t.answered.includes('gauntlet')) return { ...t, step: { kind: 'ask', q: 'gauntlet' }, pending: [] };
  if (!run.planned) {
    const plan = t.gauntlet ? run.plans.gauntlet : run.plans.normal;
    return advanceRun({ ...t, run: { ...run, ...plan, planned: true } });
  }
  const asked = run.batches.filter((b) => b.wave !== null).length;
  if (asked < run.todo.length) return { ...t, step: { kind: 'ask', q: 'batch' }, pending: [] };
  return { ...t, step: { kind: 'ask', q: 'extra' }, pending: [] };
}

/** The waves a full chapter run asks for: every wave (gauntlet: every burst) with nothing sent yet. */
export function runPlan(waves: number, gauntlet: boolean, burst: number, taken: (wave: number) => boolean): { todo: number[]; known: number[] } {
  const known: number[] = [];
  for (let w = 1; w <= waves; w++) if (taken(w)) known.push(w);
  const todo: number[] = [];
  if (gauntlet) {
    for (let s = 1; s <= waves; s += burst) {
      const burstWaves = Array.from({ length: Math.min(burst, waves - s + 1) }, (_, i) => s + i);
      if (!burstWaves.every((w) => known.includes(w))) todo.push(s);
    }
  } else for (let w = 1; w <= waves; w++) if (!known.includes(w)) todo.push(w);
  return { todo, known };
}

/** A new full chapter run (after the chapter was checked). Gauntlet is asked first; the plan is made then. */
export function newRun(t: Ticket, chapter: number, plans: ChapterRun['plans']): Ticket {
  return advance({ ...t, mode: 'chapter', cw: { chapter, wave: 1 }, answered: ['chapter_wave'], run: { chapter, todo: [], known: [], batches: [], children: [], plans, planned: false } });
}

/** The batch the run is asking for now: its wave (null = extra), and the wave asked before it. */
export function currentBatch(t: Ticket): { wave: number | null; previous: number | null; index: number; of: number } {
  const run = t.run!;
  const asked = run.batches.filter((b) => b.wave !== null).length;
  if (t.step.kind === 'ask' && t.step.q === 'batch' && asked < run.todo.length) {
    return { wave: run.todo[asked]!, previous: asked ? run.todo[asked - 1]! : null, index: asked + 1, of: run.todo.length };
  }
  return { wave: null, previous: run.todo.at(-1) ?? null, index: run.batches.length + 1, of: run.todo.length };
}

interface Outcome {
  ticket: Ticket;
  /** A short reply when the input didn't fit (shown to the player); null = the question/summary is re-sent. */
  reply: string | null;
  /** 'close': the reply asks "close this submission?" (Yes, close it / No, keep going buttons). */
  ask?: 'close';
}

const ok = (ticket: Ticket): Outcome => ({ ticket, reply: null });
const say = (ticket: Ticket, reply: string): Outcome => ({ ticket, reply });

/** Applies one player action to the ticket. */
export function handle(
  t: Ticket,
  input: Input,
  parseCw: (s: string) => ChapterWave | null,
  /** Why this chapter-wave can't be sent (already documented, no such wave), or null. */
  refuseCw: (cw: ChapterWave) => string | null = () => null,
): Outcome {
  // Cancel asks first (owner): a slip of the finger shouldn't throw a submission away.
  if (input.kind === 'button' && input.id === 'cancel') {
    if (t.step.kind === 'done' || t.step.kind === 'cancelled') return say(t, 'This submission is already closed.');
    return { ticket: t, reply: '**Close this submission?** Everything you sent here is thrown away.', ask: 'close' };
  }
  if (input.kind === 'button' && input.id === 'close') {
    if (t.step.kind === 'done' || t.step.kind === 'cancelled') return say(t, 'This submission is already closed.');
    return ok({ ...t, step: { kind: 'cancelled', reason: 'Cancelled by the player.' } });
  }
  if (input.kind === 'button' && input.id === 'keep') return t.step.kind === 'reading' ? say(t, 'OK, I am still working on it.') : ok(t);
  if (input.kind === 'button' && input.id === 'quick' && t.mode === 'questions') {
    // Pictures already sent for the current step stay.
    return ok(advance({ ...t, mode: 'quick', pictures: [...t.pictures, ...t.pending], pending: [] }));
  }
  const s = t.step;
  if (s.kind !== 'ask' && s.kind !== 'confirm') return say(t, 'Hold on, I am still working on it.');
  if (input.kind === 'button' && input.id === 'redo') return redo(t);

  if (s.kind === 'confirm') {
    if (input.kind === 'button' && input.id === 'confirm') return ok({ ...t, step: { kind: 'done' } });
    if (input.kind === 'button' && input.id === 'wrong') return ok({ ...t, step: { kind: 'ask', q: 'fix' }, pending: [] });
    return say(t, 'Press **Looks right** or **Something is wrong**.');
  }

  const q = s.q;
  if (t.mode === 'chapter' && (q === 'batch' || q === 'extra')) return handleRun(t, q, input);
  const answer = (patch: Partial<Ticket>): Outcome => {
    const next = { ...t, ...patch, answered: [...new Set([...t.answered, q])] };
    return ok(q === 'more' || q === 'fix' ? { ...next, step: { kind: 'reading' }, pending: [] } : advance(next));
  };

  if (input.kind === 'pictures') {
    if (q === 'gauntlet' || q === 'junk' || q === 'chapter_wave') return say(t, 'I need an answer to the question first (pictures come next).');
    if (q === 'all') {
      const pics = input.pictures.map((p) => ({ ...p, from: 'all' }));
      return say({ ...t, pending: [...t.pending, ...pics] }, `Got ${t.pending.length + pics.length} screenshot(s). Send the rest, then press **Done**. Wrong one? Press **Redo**.`);
    }
    const pics = input.pictures.map((p) => ({ ...p, from: q }));
    return say({ ...t, pending: [...t.pending, ...pics] }, `Got ${t.pending.length + pics.length} picture(s). Send more, or press **Done**. Wrong one? Press **Redo**.`);
  }

  switch (q) {
    case 'gauntlet':
      if (input.kind === 'button' && (input.id === 'yes' || input.id === 'no')) return answer({ gauntlet: input.id === 'yes' });
      return say(t, 'Press **Yes** or **No**.');
    case 'all': {
      if (input.kind === 'text') {
        const n = junkFrom(input.text);
        if (n !== null && n <= 30) return say({ ...t, junk: n, answered: [...new Set([...t.answered, 'junk' as const])] }, `Noted: ${n} junk item(s). Send the screenshots, then press **Done**.`);
        return say(t, 'Send the screenshots as pictures, then press **Done**. (You can type the junk count like `junk 2`.)');
      }
      if (input.kind === 'button' && input.id === 'done') {
        if (!t.pending.length && !t.pictures.length) return say(t, 'Send the screenshots first (as pictures), then press **Done**.');
        return ok(advance({ ...t, pictures: [...t.pictures, ...t.pending], answered: [...new Set([...t.answered, 'all' as const, ...PICTURE_STEPS])] }));
      }
      return say(t, 'Send the screenshots as pictures, then press **Done**.');
    }
    case 'junk': {
      const n = input.kind === 'text' ? Number(input.text.trim().replace(/\s*junk$/i, '')) : NaN;
      if (input.kind === 'button' && input.id === 'skip') return answer({ junk: 0 });
      if (!Number.isInteger(n) || n < 0 || n > 30) return say(t, 'Type the number of junk items in the enemy bag (0 if none).');
      return answer({ junk: n });
    }
    case 'chapter_wave': {
      const cw = input.kind === 'text' ? parseCw(input.text) : null;
      if (!cw) return say(t, 'Type the chapter and round like `66-1`.');
      const refused = refuseCw(cw);
      if (refused) return say(t, `${refused} Type another one, or press **Cancel**.`);
      return answer({ cw });
    }
    case 'fix':
      if (input.kind === 'text') return say({ ...t, notes: [...t.notes, input.text.slice(0, 500)] }, 'Noted. Send pictures if they help, then press **Done**.');
      if (input.kind === 'button' && input.id === 'done') return answer({ pictures: [...t.pictures, ...t.pending], rounds: 0 });
      return say(t, 'Tell me what is wrong, or send pictures, then press **Done**.');
    default: {
      // Picture questions: enemy, cards, power, more.
      if (input.kind === 'button' && input.id === 'done') {
        if (q === 'enemy' && !t.pending.length && !t.pictures.length) return say(t, 'Send the enemy bag first.');
        if (q === 'power' && !t.pending.length) return say(t, 'Send the victory screen: win, tap **View Backpack** (top right), screenshot.');
        return answer({ pictures: [...t.pictures, ...t.pending] });
      }
      if (input.kind === 'button' && input.id === 'skip' && q !== 'enemy' && q !== 'power') return answer({});
      return say(t, 'Send screenshots as pictures, then press **Done**.');
    }
  }
}

/**
 * "Redo" (owner: for a wrong screenshot): throws away the screenshots sent for this step. With none sent yet, it goes
 * back one step (one wave in a full chapter run) and throws away that step's screenshots, so they can be sent again.
 */
function redo(t: Ticket): Outcome {
  const s = t.step;
  if (s.kind !== 'ask') return say(t, 'Nothing to redo here. Press **Something is wrong** if the reading is off.');
  if (t.pending.length) {
    const n = t.pending.length;
    return say({ ...t, pending: [] }, `Removed the ${n} screenshot${n === 1 ? '' : 's'} you just sent. Send the right ${n === 1 ? 'one' : 'ones'}, then go on.`);
  }
  const fresh = { pending: [] as Picture[], junk: null, answered: t.answered.filter((a) => a !== 'junk') };
  if (t.mode === 'chapter' && t.run && (s.q === 'batch' || s.q === 'extra')) {
    const last = t.run.batches.at(-1);
    if (!last) return say(t, 'Nothing to redo yet.');
    const run = { ...t.run, batches: t.run.batches.slice(0, -1) };
    const step: Step = last.wave === null ? { kind: 'ask', q: 'batch', detail: ['extra'] } : { kind: 'ask', q: 'batch' };
    return ok({ ...t, ...fresh, run, step });
  }
  // Step by step / quick mode: back to the step of the last screenshots that went in.
  const from = t.pictures.at(-1)?.from as QuestionId | undefined;
  if (!from || !['enemy', 'cards', 'power', 'all'].includes(from)) return say(t, 'Nothing to redo yet.');
  const back = new Set<QuestionId>(from === 'all' ? ['all', ...PICTURE_STEPS] : [from]);
  return ok({ ...t, ...fresh, pictures: t.pictures.filter((p) => p.from !== from), answered: fresh.answered.filter((a) => !back.has(a)), step: { kind: 'ask', q: from } });
}

/** Full chapter run: a batch of screenshots (with its junk count), the extra-wave check, "Send all". */
function handleRun(t: Ticket, q: 'batch' | 'extra', input: Input): Outcome {
  const run = t.run!;
  if (q === 'extra') {
    if (input.kind === 'button' && input.id === 'more') return ok({ ...t, step: { kind: 'ask', q: 'batch', detail: ['extra'] }, pending: [] });
    if (input.kind === 'button' && input.id === 'confirm') {
      if (!run.batches.some((b) => b.pictures.length)) return say(t, 'No screenshots were sent, so there is nothing to send. Press **Cancel** to stop.');
      return ok({ ...t, step: { kind: 'reading' } });
    }
    return say(t, 'Press **Add another round** or **Send all**.');
  }
  const junkKey = 'junk' as const;
  const pendingJunk = t.answered.includes(junkKey) ? t.junk : null;
  if (input.kind === 'pictures') {
    const pics = input.pictures.map((p) => ({ ...p, from: 'batch' }));
    return say({ ...t, pending: [...t.pending, ...pics] }, `Got ${t.pending.length + pics.length} screenshot(s) for this round. Send the rest, then press **Next**. Wrong one? Press **Redo**.`);
  }
  if (input.kind === 'text') {
    const n = junkFrom(input.text);
    if (n !== null && n <= 30) return say({ ...t, junk: n, answered: [...new Set([...t.answered, junkKey])] }, `Noted: ${n} junk item(s) for this round.`);
    return say(t, 'Send this round\'s screenshots as pictures (type the junk count like `junk 2`), then press **Next**.');
  }
  if (input.kind === 'button' && (input.id === 'done' || input.id === 'skip')) {
    const extra = t.step.kind === 'ask' && t.step.detail?.[0] === 'extra';
    if (input.id === 'done' && !t.pending.length) return say(t, 'Send this round\'s screenshots first, then press **Next**. Can\'t do this round? Press **Skip this round**.');
    const wave = extra ? null : currentBatch(t).wave;
    const batch = { wave, pictures: input.id === 'skip' ? [] : t.pending, junk: input.id === 'skip' ? null : pendingJunk };
    // Extra batches that were skipped add nothing.
    const batches = extra && input.id === 'skip' ? run.batches : [...run.batches, batch];
    const next: Ticket = { ...t, run: { ...run, batches }, pending: [], junk: null, answered: t.answered.filter((a) => a !== junkKey) };
    return ok(extra ? { ...next, step: { kind: 'ask', q: 'extra' } } : advance(next));
  }
  return say(t, 'Send this round\'s screenshots, then press **Next**.');
}

/** After a reading (`failed`: pictures the bot couldn't open; asked for again, so they leave the ticket): ask for more (at most MAX_ROUNDS times), or the chapter-wave, or show the summary. */
export function afterReading(t: Ticket, r: { cw: ChapterWave | null; missing: string[]; reading: Reading; built: BuiltSummary[]; problems: string[]; failed: Picture[] }): Ticket {
  const base: Ticket = { ...t, reading: r.reading, built: r.built, problems: r.problems, cw: t.waveFromScreenshot ? (r.cw ?? t.cw) : (t.cw ?? r.cw) };
  if (r.missing.length && t.rounds < MAX_ROUNDS) {
    return { ...base, pictures: t.pictures.filter((p) => !r.failed.includes(p)), rounds: t.rounds + 1, answered: base.answered.filter((q) => q !== 'more'), step: { kind: 'ask', q: 'more', detail: r.missing }, pending: [] };
  }
  if (!base.cw) return { ...base, answered: base.answered.filter((q) => q !== 'chapter_wave'), step: { kind: 'ask', q: 'chapter_wave' }, pending: [] };
  return { ...base, step: { kind: 'confirm' } };
}

/** The waves a submission covers: one wave, or the 4 waves of a gauntlet burst. */
export function wavesCovered(cw: ChapterWave, count: number, gauntlet: boolean, burst: number): number[] {
  if (!gauntlet) return [cw.wave];
  const start = Math.floor((cw.wave - 1) / burst) * burst + 1;
  return Array.from({ length: Math.min(count, burst) }, (_, i) => start + i);
}
