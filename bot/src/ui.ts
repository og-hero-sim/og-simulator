/** What the bot shows on Discord: the listing, the chapter popups and each submission step. Plain API JSON, so it's testable. */
import { fileURLToPath } from 'node:url';
import { formatShown } from '../../src/engine/numbers';
import { type ChapterWave, allChapterWaves, checkDuplicate, compactRanges, keyOf, missingList, parseChapterWave, validChapterWave, wavesIn } from './chapters';
import type { BotConfig } from './config';
import { type Ticket, currentBatch } from './session';
import { forGauntlet, txt } from './texts';

export const ID = {
  steps: 'ogb:steps',
  chapter: 'ogb:chapter',
  check: 'ogb:check',
  /** The chapter-wave popup, before anything else: ogb:cw:<check|steps|chapter>. */
  checkModal: (mode: CheckMode) => `ogb:cw:${mode}`,
  /** Ticket buttons: ogb:t:<ticket id>:<action>. */
  ticket: (id: number, action: string) => `ogb:t:${id}:${action}`,
};

export type CheckMode = 'check' | 'steps' | 'chapter';

export function parseTicketButton(customId: string): { id: number; action: string } | null {
  const m = /^ogb:t:(\d+):(\w+)$/.exec(customId);
  return m ? { id: Number(m[1]), action: m[2]! } : null;
}

const enum Style {
  Primary = 1,
  Secondary = 2,
  Success = 3,
  Danger = 4,
  Link = 5,
}

interface Button {
  type: 2;
  style: Style;
  label: string;
  custom_id?: string;
  url?: string;
}
export interface Row {
  type: 1;
  components: Button[];
}
export interface View {
  content: string;
  embeds?: { title?: string; description: string; color: number }[];
  components: Row[];
  /** Pictures sent with the message (the sample screenshots). */
  files?: { attachment: string; name: string }[];
}

/** Sample screenshots for step by step (owner: one per step, for players who haven't done this before). */
// Owner: make it blatantly obvious, so one example per modifier and per item (the tapped one outlined in yellow).
export const SAMPLES: Partial<Record<string, string[]>> = {
  enemy: ['enemy-1.jpg', 'enemy-2.jpg'],
  cards: ['item-1.jpg', 'item-2.jpg', 'item-3.jpg', 'item-4.jpg'],
  power: ['victory.jpg'],
};
export const samplePath = (name: string) => fileURLToPath(new URL(`../samples/${name}`, import.meta.url));

const button = (label: string, custom_id: string, style = Style.Secondary): Button => ({ type: 2, style, label, custom_id });
/** About how wide a button is on a phone, in units of one letter: its text, plus 4 for the space around it. */
const buttonWidth = (b: { label: string }) => b.label.length + 4;
/** What fits next to each other on a phone (owner's screenshot, 2026-12-16: wider rows get cut to "D..." and "I ..."). */
export const PHONE_ROW = 38;

/** Buttons in as many rows as a phone needs to show their whole text (Discord allows 5 rows of 5). */
export function buttonRows<B extends { label: string }>(...buttons: B[]): { type: 1; components: B[] }[] {
  const out: { type: 1; components: B[] }[] = [];
  let width = Infinity;
  for (const b of buttons) {
    if (width + buttonWidth(b) > PHONE_ROW || out.at(-1)!.components.length === 5) {
      out.push({ type: 1, components: [] });
      width = 0;
    }
    out.at(-1)!.components.push(b);
    width += buttonWidth(b);
  }
  return out;
}

/** Discord's message limit. */
export const MAX_MESSAGE = 2000;

/** Discord's limit for one embed's text. */
export const MAX_EMBED = 4096;

/**
 * The listing (owner: every chapter must show, no "…and more"): chapters with every wave missing collapse into
 * ranges ("1-60, 62-225"), partly done chapters list their missing waves several to a line. Split over more
 * embeds only if it ever outgrows one.
 */
/**
 * `documented`: chapter-waves in the simulator's data (their PR is merged). `inReview`: sent but not merged yet
 * (waiting for Approve, or in an open data PR); they don't count as documented, and nobody should send them again.
 */
export function listingView(cfg: BotConfig, documented: ReadonlySet<string>, inReview: ReadonlySet<string> = new Set()): View {
  const total = allChapterWaves(cfg.chapters).length;
  const done = allChapterWaves(cfg.chapters).filter((c) => documented.has(keyOf(c))).length;
  const missing = missingList(cfg.chapters, new Set([...documented, ...inReview]), { countTwins: false });
  const reviewing = missingList(cfg.chapters, new Set([...allChapterWaves(cfg.chapters).map(keyOf)].filter((k) => !inReview.has(k) || documented.has(k))), { countTwins: false });
  const whole = missing.filter((m) => m.waves.length === wavesOf(cfg, m.chapter)).map((m) => m.chapter);
  const part = missing.filter((m) => m.waves.length !== wavesOf(cfg, m.chapter));
  const parts: string[] = [`**${done} of ${total}** rounds documented. Pick one you can reach, then press a button below. Not sure? Press **Check a chapter**.`];
  if (!missing.length && !reviewing.length) parts.push('Every round is documented. Thank you all!');
  if (whole.length) parts.push(`**No rounds yet:** chapters ${compactRanges(whole)}`);
  if (part.length) parts.push(`**Rounds still missing:**\n${part.map((m) => `**${m.chapter}**: ${compactRanges(m.waves)}`).join(' · ')}`);
  if (reviewing.length) parts.push(`**Sent, waiting for review** (don't send these):\n${reviewing.map((m) => `**${m.chapter}**: ${compactRanges(m.waves)}`).join(' · ')}`);
  const embeds: { title?: string; description: string; color: number }[] = [];
  let cur = '';
  for (const piece of parts.join('\n\n').split(/(?<= · )|(?=\n\n)/)) {
    if (cur.length + piece.length > MAX_EMBED - 10) {
      embeds.push({ description: cur, color: 0x8b5cf6 });
      cur = '';
    }
    cur += piece;
  }
  if (cur) embeds.push({ description: cur, color: 0x8b5cf6 });
  embeds[0]!.title = cfg.discord.listing_title;
  return {
    content: '',
    embeds: embeds.slice(0, 10),
    components: buttonRows(button(cfg.discord.step_label, ID.steps, Style.Primary), button('Submit a full chapter', ID.chapter), button('Check a chapter', ID.check)),
  };
}

function wavesOf(cfg: BotConfig, ch: number) {
  return allChapterWaves(cfg.chapters).filter((c) => c.chapter === ch).length;
}

/** The small chapter-wave popup: behind "Check a chapter", and the first step of both submit buttons (owner: never let
 * players add pictures just to hear it's a duplicate). */
export function checkModal(mode: CheckMode = 'check') {
  if (mode === 'chapter') {
    return {
      custom_id: ID.checkModal(mode),
      title: 'Submit a full chapter',
      components: [{ type: 18, label: 'Chapter', description: 'Just the chapter number, like 66. I ask for each missing round in turn.', component: { type: 4, custom_id: 'cw', style: 1, required: true, max_length: 4, placeholder: '66' } }],
    } as const;
  }
  return {
    custom_id: ID.checkModal(mode),
    title: mode === 'check' ? 'Check a chapter' : 'Which chapter and round?',
    components: [{ type: 18, label: txt('popup.chapter.label'), description: txt('popup.chapter.hint'), component: { type: 4, custom_id: 'cw', style: 1, required: true, max_length: 10, placeholder: '66-1' } }],
  } as const;
}

/**
 * "Submit a full chapter": may this chapter be sent, and which waves are already taken (documented or waiting for
 * review)? Gauntlet or not is asked in the thread.
 */
export function checkChapter(cfg: BotConfig, text: string, taken: ReadonlySet<string>): { ok: boolean; text: string; chapter: number | null; waves: number } {
  const n = Number(/^\s*(?:ch(?:apter)?\s*)?(\d{1,3})\s*$/i.exec(text)?.[1]);
  if (!n) return { ok: false, chapter: null, waves: 0, text: 'Type just the chapter number, like `66`.' };
  if (n < cfg.chapters.first || n > cfg.chapters.last) return { ok: false, chapter: null, waves: 0, text: `**Chapter ${n} does not exist.** Chapters go from ${cfg.chapters.first} to ${cfg.chapters.last}.` };
  const waves = wavesIn(cfg.chapters, n);
  const open = Array.from({ length: waves }, (_, i) => i + 1).filter((w) => !taken.has(keyOf({ chapter: n, wave: w })));
  if (!open.length) return { ok: false, chapter: n, waves, text: `Every round of chapter ${n} is already documented or waiting for review. Thank you anyway! Pick another chapter.` };
  return { ok: true, chapter: n, waves, text: `Chapter ${n}: ${open.length} of ${waves} rounds still needed (${compactRanges(open)}).` };
}

/** The answer to "Check a chapter" (and the first step-by-step question): may this chapter-wave be sent? */
export function checkChapterWave(cfg: BotConfig, text: string, documented: ReadonlySet<string>, inReview: ReadonlySet<string> = new Set()): { ok: boolean; text: string; cw: ChapterWave | null } {
  const cw = parseChapterWave(text);
  if (!cw) return { ok: false, cw: null, text: 'Type the chapter and round like `66-1`.' };
  const bad = validChapterWave(cfg.chapters, cw);
  if (bad) {
    const n = cw.chapter >= cfg.chapters.first && cw.chapter <= cfg.chapters.last ? wavesIn(cfg.chapters, cw.chapter) : 0;
    if (!n) return { ok: false, cw, text: bad };
    const open: number[] = [];
    for (let w = 1; w <= n; w++) if (!documented.has(keyOf({ chapter: cw.chapter, wave: w }))) open.push(w);
    const status = open.length === n ? `None of its rounds are documented yet, so any of them helps.`
      : open.length === 0 ? `All its rounds are already documented.`
      : `Still missing: round ${compactRanges(open)}.`;
    return { ok: false, cw, text: `${bad}\n${status}` };
  }
  if (inReview.has(keyOf(cw)) && !documented.has(keyOf(cw))) return { ok: false, cw, text: `Chapter ${keyOf(cw)} was already sent and is waiting for review. Thank you anyway! Pick another one.` };
  const d = checkDuplicate(cfg.chapters, cw, new Set([...documented, ...inReview]));
  if (d.exact) return { ok: false, cw, text: `Chapter ${keyOf(cw)} is already documented. Thank you anyway! Pick another one.` };
  if (d.twins.length) return { ok: true, cw, text: `Chapter ${keyOf(cw)} isn't documented yet. ${d.twins.map(keyOf).join(', ')} (same monsters, 25 chapters apart) is, but yours still helps. Go ahead!` };
  return { ok: true, cw, text: `Chapter ${keyOf(cw)} isn't documented yet. Go ahead and send it!` };
}

const QUESTION_TEXT = {
  all: 'ask.all',
  gauntlet: 'ask.gauntlet',
  enemy: 'ask.enemy',
  cards: 'ask.items',
  power: 'ask.victory',
  junk: 'ask.junk',
  chapter_wave: 'ask.chapter',
  fix: 'ask.fix',
} as const;

const fmt = (n: number | null) => (n === null ? '?' : formatShown(n));

/** The message for the ticket's current step. */
export function ticketView(t: Ticket, cfg: BotConfig): View {
  const b = (action: string, label: string, style?: Style) => button(label, ID.ticket(t.id, action), style);
  const cancel = b('cancel', 'Cancel', Style.Danger);
  const quick = t.mode === 'questions' ? [b('quick', "I know what I'm doing")] : [];
  const s = t.step;
  const wave = t.cw ? `round ${t.cw.wave}` : 'this round';
  switch (s.kind) {
    case 'reading':
      if (t.mode === 'chapter') return { content: `Got it! I read the rounds one by one (about a minute each) and show each one here to check.`, components: [] };
      return { content: `Reading your screenshots${t.parent && t.cw ? ` for **round ${t.cw.wave}**` : ''}… (about a minute)`, components: [] };
    case 'done':
      if (t.parent) return { content: `Saved ${wave}, thank you!`, components: [] };
      if (t.mode === 'chapter') return { content: `All rounds are done, thank you! They count as documented once a moderator has checked them. This thread closes in ${cfg.discord.close_after_min} minutes.`, components: [] };
      return { content: `Saved, thank you! ${t.cw ? `Chapter ${keyOf(t.cw)} counts as documented once a moderator has checked it.` : ''} This thread closes in ${cfg.discord.close_after_min} minutes.`, components: [] };
    case 'cancelled':
      if (t.parent) return { content: `Not saved (${wave}): ${s.reason}`, components: [] };
      return { content: `Closed: ${s.reason} This thread will be deleted in a moment.`, components: [] };
    case 'confirm':
      return { content: summary(t), components: buttonRows(b('confirm', 'Looks right', Style.Success), b('wrong', 'Something is wrong'), cancel) };
    case 'ask': {
      if (t.mode === 'chapter' && (s.q === 'batch' || s.q === 'extra')) return runView(t, cfg, b, cancel);
      if (t.mode === 'chapter' && s.q === 'gauntlet') {
        return { content: `📍 **Chapter ${t.run!.chapter}** (full chapter)\n${txt('ask.gauntlet')}`, components: buttonRows(b('yes', 'Yes'), b('no', 'No', Style.Primary), cancel) };
      }
      // Every question shows the chapter-wave picked, so the player knows which one they're sending (owner).
      const asked = askView(s, b, cancel, s.q === 'gauntlet' || s.q === 'enemy' ? quick : [], t.gauntlet === true);
      // Step by step shows an example screenshot under each picture question.
      const samples = t.mode === 'questions' ? SAMPLES[s.q] : undefined;
      const caption = s.q === 'enemy' ? '*Examples below: one screenshot per modifier.*' : s.q === 'cards' ? '*Examples below: one screenshot per item.*' : '*Example below.*';
      const v: View = samples ? { ...asked, content: `${asked.content}\n${caption}`, files: samples.map((f) => ({ attachment: samplePath(f), name: `example-${f}` })) } : asked;
      return t.cw && s.q !== 'chapter_wave' ? { ...v, content: `📍 **Chapter ${t.cw.chapter}, round ${t.cw.wave}**${t.gauntlet ? ' (gauntlet)' : ''}\n${v.content}` } : v;
    }
  }
}

type Btn = ReturnType<typeof button>;

/** A Redo button under "Got 2 screenshots", so a wrong one can go right away. */
export const redoRow = (id: number): Row[] => buttonRows(button('Redo', ID.ticket(id, 'redo')));

/** Under "Close this submission?". */
export const closeRow = (id: number): Row[] => buttonRows(button('Yes, close it', ID.ticket(id, 'close'), Style.Danger), button('No, keep going', ID.ticket(id, 'keep'), Style.Primary));

function askView(s: Extract<Ticket['step'], { kind: 'ask' }>, b: (action: string, label: string, style?: Style) => Btn, cancel: Btn, extra: Btn[], gauntlet: boolean): View {
  if (s.q === 'more') {
    const list = (s.detail ?? []).map((d) => `- ${d}`).join('\n');
    return { content: `I still need:\n${list}\nSend them, then press **Done** (or **Skip** to go on without them).`, components: buttonRows(b('done', 'Done', Style.Primary), b('skip', 'Skip'), ...extra, b('redo', 'Redo'), cancel) };
  }
  const text = forGauntlet(txt(QUESTION_TEXT[s.q as keyof typeof QUESTION_TEXT]), gauntlet);
  if (s.q === 'gauntlet') return { content: text, components: buttonRows(b('yes', 'Yes'), b('no', 'No', Style.Primary), ...extra, cancel) };
  if (s.q === 'junk') return { content: text, components: buttonRows(b('skip', 'None (0)'), b('redo', 'Redo'), cancel) };
  if (s.q === 'chapter_wave') return { content: text, components: buttonRows(cancel) };
  if (s.q === 'all') return { content: text, components: buttonRows(b('done', 'Done', Style.Primary), b('redo', 'Redo'), cancel) };
  const skip = s.q === 'cards' ? [b('skip', 'No items')] : [];
  return { content: text, components: buttonRows(b('done', 'Done', Style.Primary), ...skip, ...extra, b('redo', 'Redo'), cancel) };
}

const wavesText = (waves: number[]) => (waves.length === 1 ? `round ${waves[0]}` : `rounds ${compactRanges(waves)}`);

/**
 * Full chapter run: the wave to send now (with a loud warning when a known wave was jumped over, owner: players go
 * to the next wave in the game by habit), an extra wave, or the last check before "Send all".
 */
function runView(t: Ticket, cfg: BotConfig, b: (action: string, label: string, style?: Style) => Btn, cancel: Btn): View {
  const run = t.run!;
  const g = t.gauntlet === true;
  const burst = cfg.chapters.gauntlet.burst;
  const span = (w: number) => (g ? Array.from({ length: Math.min(burst, wavesIn(cfg.chapters, run.chapter) - w + 1) }, (_, i) => w + i) : [w]);
  const label = (w: number) => (g ? `rounds ${w}-${span(w).at(-1)}` : `round ${w}`);
  const s = t.step as Extract<Ticket['step'], { kind: 'ask' }>;
  const junkNote = t.answered.includes('junk') ? `\nNoted: ${t.junk} junk item(s).` : '';
  if (s.q === 'batch' && s.detail?.[0] === 'extra') {
    return {
      content: `📍 **Chapter ${run.chapter} · extra round**\nSend every screenshot of the round you missed. I read its round number from the victory screen.\n${forGauntlet(txt('ask.batch'), g)}${junkNote}`,
      components: buttonRows(b('done', 'Next', Style.Primary), b('skip', 'Back'), b('redo', 'Redo'), cancel),
    };
  }
  if (s.q === 'batch') {
    const c = currentBatch(t);
    const w = c.wave!;
    const lines = [`📍 **Chapter ${run.chapter} · ${label(w)}** (${c.index} of ${c.of})`];
    const skipped = (from: number, to: number) => run.known.filter((k) => k > from && k < to);
    const before = c.previous === null ? skipped(0, w) : skipped(c.previous + (g ? burst - 1 : 0), w);
    if (before.length) {
      lines.push(
        c.previous === null
          ? `⚠️ **We start at ${label(w)}.** ${wavesText(before)[0]!.toUpperCase()}${wavesText(before).slice(1)} ${before.length > 1 ? 'are' : 'is'} already documented, so I don't need ${before.length > 1 ? 'them' : 'it'}.`
          : `⚠️ **Heads up: we just jumped from ${label(c.previous)} to ${label(w)}.** ${wavesText(before)[0]!.toUpperCase()}${wavesText(before).slice(1)} ${before.length > 1 ? 'are' : 'is'} already documented, so skip ${before.length > 1 ? 'them' : 'it'}. Send **${label(w)}** now.`,
      );
    }
    lines.push(forGauntlet(txt('ask.batch'), g) + junkNote);
    return { content: lines.join('\n'), components: buttonRows(b('done', 'Next', Style.Primary), b('skip', 'Skip this round'), b('redo', 'Redo'), cancel) };
  }
  // The last check (owner: make clear what was already known, in case a known wave went into another wave's slot).
  const sent = run.batches.filter((x) => x.wave !== null && x.pictures.length).map((x) => x.wave!);
  const skippedByPlayer = run.batches.filter((x) => x.wave !== null && !x.pictures.length).map((x) => x.wave!);
  const extras = run.batches.filter((x) => x.wave === null).length;
  const lines = [`📍 **Chapter ${run.chapter}**: that was every round I needed.`];
  lines.push(`• You sent: ${sent.length ? sent.map(label).join(', ') : 'nothing yet'}${extras ? ` + ${extras} extra` : ''}.`);
  if (skippedByPlayer.length) lines.push(`• You skipped: ${skippedByPlayer.map(label).join(', ')}.`);
  if (run.known.length) {
    lines.push(
      `⚠️ **Already documented, so I did not ask for them: ${wavesText(run.known)}.**`,
      `If you played one of those anyway and sent it in another round's place (for example 5, then 6, then 7), no problem: I read the round from each victory screen. If that pushed a round out, press **Add another round** and send it.`,
    );
  } else lines.push('Missed one? Press **Add another round**.');
  lines.push('All good? Press **Send all**.');
  return { content: lines.join('\n'), components: buttonRows(b('confirm', 'Send all', Style.Success), b('more', 'Add another round'), b('redo', 'Redo last round'), cancel) };
}

/** The reading, for the player to check. */
export function summary(t: Ticket): string {
  const lines = [`**Chapter ${t.cw ? keyOf(t.cw) : '?'}**${t.reading?.chapter_name ? ` · ${t.reading.chapter_name}` : ''}${t.gauntlet ? ' · gauntlet' : ''}`];
  for (const m of t.built ?? []) {
    const power = m.power === null ? '?' : `${fmt(m.power)}${m.powerEstimated ? ' (estimated)' : ''}`;
    lines.push(`- Round ${m.wave}: **${m.name || '?'}** · HP ${fmt(m.hp)} · Power ${power} · [Test it in the simulator](<${m.link}>)`);
  }
  if (t.problems?.length) lines.push('', ...t.problems.map((p) => `⚠️ ${p}`));
  lines.push('', 'Is this right? Open the test link to check the bag.');
  let out = lines.join('\n');
  if (out.length > MAX_MESSAGE) out = `${out.slice(0, MAX_MESSAGE - 1)}…`;
  return out;
}

/** The note to the moderators' channel when a submission is saved. */
export function modNote(t: Ticket, userTag: string, flags: string[]): string {
  const lines = [`#${t.id} **${t.cw ? keyOf(t.cw as ChapterWave) : '?'}** from ${userTag}${t.gauntlet ? ' (gauntlet)' : ''}`];
  for (const m of t.built ?? []) lines.push(`- ${m.wave}: ${m.name} · HP ${fmt(m.hp)} · Power ${fmt(m.power)}${m.powerEstimated ? ' (est.)' : ''} · [code](<${m.link}>)`);
  if (flags.length) lines.push(...flags.map((f) => `🔎 ${f}`));
  const out = lines.join('\n');
  return out.length > MAX_MESSAGE ? `${out.slice(0, MAX_MESSAGE - 1)}…` : out;
}
