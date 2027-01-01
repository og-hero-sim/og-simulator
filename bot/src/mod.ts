/** #mod-channel: the Approve / Reject buttons under each saved submission, and what the slash commands answer (their list: commands.ts). */
import { existsSync } from 'node:fs';
import { monsterLink } from './build';
import { type CommandCall, HELP } from './commands';
import type { BotConfig } from './config';
import { toEntry } from './export';
import { type ExportResult, KEY_LAST } from './exporter';
import type { Ticket } from './session';
import { dayOf, type ItemNote, monthOf, type Store, type StoredMonster, type UsageTotals } from './store';
import { buttonRows } from './ui';
import { DEFAULT_TEXTS, TEXT_KEYS, checkText, getOverrides, isTextKey, setOverrides, txt } from './texts';
import { cut, errorText } from './words';

export type ModAction = 'approve' | 'reject' | 'undo' | 'explain';
const MOD_ID = (submission: number, action: ModAction) => `ogb:mod:${submission}:${action}`;

export function parseModButton(customId: string): { submission: number; action: ModAction } | null {
  const m = /^ogb:mod:(\d+):(approve|reject|undo|explain)$/.exec(customId);
  return m ? { submission: Number(m[1]), action: m[2] as ModAction } : null;
}

/** Discord allows 5 boxes per popup: the first 5 unclear items (more are rare; /pending shows them all). */
export function explainModal(submission: number, notes: readonly ItemNote[]) {
  return {
    custom_id: `ogb:explain:${submission}`,
    title: `Explain unclear text (#${submission})`,
    components: notes.slice(0, 5).map((n, i) => ({
      type: 18,
      label: cut(n.item, 45),
      description: cut(`"${n.text}": ${n.unclear}`, 100),
      component: { type: 4, custom_id: `x${i}`, style: 2, required: false, max_length: 1000, placeholder: 'What it really does in game', ...(n.explanation ? { value: n.explanation } : {}) },
    })),
  };
}

export const parseExplainModal = (customId: string) => Number(/^ogb:explain:(\d+)$/.exec(customId)?.[1]) || null;

const btn = (label: string, custom_id: string, style: number) => ({ type: 2, style, label, custom_id });

/** The buttons under a saved submission's note. */
export function reviewButtons(submission: number, state: 'pending' | 'approved' | 'rejected' | 'exported', unclear = 0) {
  if (state === 'exported') return [];
  const explain = unclear ? [btn(`Explain unclear text (${unclear})`, MOD_ID(submission, 'explain'), 1)] : [];
  if (state === 'pending') return buttonRows(btn('Approve', MOD_ID(submission, 'approve'), 3), btn('Reject', MOD_ID(submission, 'reject'), 4), ...explain);
  return buttonRows(btn('Undo', MOD_ID(submission, 'undo'), 2), ...(state === 'approved' ? explain : []));
}

/** The line added under the note after a moderator's call. */
export function reviewLine(action: 'approve' | 'reject' | 'undo', who: string): string {
  if (action === 'approve') return `✅ Approved by ${who}. It goes into the next data PR (\`/pr\` to send it now).`;
  if (action === 'reject') return `❌ Rejected by ${who}. The round is open again for a new submission.`;
  return `↩️ ${who} undid that: waiting for Approve or Reject again.`;
}

/** Strips the old ✅ / ❌ / ↩️ / 📝 lines so only the latest call shows. */
export function withoutReviewLines(content: string): string {
  return content
    .split('\n')
    .filter((l) => !/^(✅|❌|↩️|📝) /.test(l))
    .join('\n');
}

/** Under the note: which unclear texts are explained. */
export function explainLine(notes: readonly ItemNote[]): string {
  if (!notes.length) return '';
  const done = notes.filter((n) => n.explanation).length;
  return `📝 Unclear item text explained: ${done}/${notes.length}${done < notes.length ? ' (press Explain; it goes into the data PR)' : ''}`;
}

const fmt = (x: number) => x.toLocaleString('en-US');

/**
 * `/usage`: the configured model, the one that last answered, and usage per month (newest first). The cost is the
 * bot's own estimate from the token counts; the Anthropic dashboard has the real bill and the spending cap.
 */
function usageReport(store: Store, cfg: BotConfig, now = Date.now()): string {
  const last = store.get('claude:last_model');
  const out = [
    `**Model:** \`${cfg.claude.model}\` (set in bot/config.yaml)${cfg.claude.fallbacks ? ', with the automatic fallback if it declines' : ''}`,
    `**Last reading answered by:** ${last ? `\`${last}\`` : 'no readings yet'}`,
    '**Usage per month** (cost estimated from tokens; the Anthropic dashboard has the real bill)',
  ];
  const months = store.months();
  if (!months.includes(monthOf(now))) months.unshift(monthOf(now));
  for (const month of months.slice(0, 12)) {
    const rows = store.usage(month);
    const calls = rows.reduce((a, r) => a + r.calls, 0);
    const input = rows.reduce((a, r) => a + r.input + r.cacheRead + r.cacheWrite, 0);
    const cached = rows.reduce((a, r) => a + r.cacheRead, 0);
    const output = rows.reduce((a, r) => a + r.output, 0);
    const usd = store.spent(month);
    if (!calls && !usd) {
      out.push(`- ${month}: no readings`);
      continue;
    }
    const models = rows.length > 1 ? ` (${rows.map((r) => `${r.calls} on \`${r.model}\``).join(', ')})` : '';
    out.push(
      calls
        ? `- ${month}: ${calls} reading${calls === 1 ? '' : 's'}${models} · about $${usd.toFixed(2)} · input ${fmt(input)} tokens (${input ? Math.round((cached / input) * 100) : 0}% from cache) · output ${fmt(output)}`
        : `- ${month}: about $${usd.toFixed(2)} (token counts started being kept later)`,
    );
  }
  return out.join('\n');
}

const kTok = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
const usageLine = (label: string, u: UsageTotals | undefined) => {
  if (!u?.calls) return `- ${label}: no readings`;
  const input = u.input + u.cacheRead + u.cacheWrite;
  return `- ${label}: ${u.calls} reading${u.calls === 1 ? '' : 's'} · about $${u.usd.toFixed(2)} · in ${kTok(input)} (${input ? Math.round((u.cacheRead / input) * 100) : 0}% cache) · out ${kTok(u.output)}`;
};
const addUp = (list: (UsageTotals | undefined)[]): UsageTotals =>
  list.reduce<UsageTotals>((a, u) => (u ? { calls: a.calls + u.calls, input: a.input + u.input, cacheRead: a.cacheRead + u.cacheRead, cacheWrite: a.cacheWrite + u.cacheWrite, output: a.output + u.output, usd: a.usd + u.usd } : a), { calls: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, usd: 0 });

/** `/usage` per day (last 30 days) and per week (last 4 weeks of 7 days, ending today). Days are UTC, like the game. */
function usageByPeriod(store: Store, kind: 'day' | 'week', now = Date.now()): string[] {
  const DAY = 86_400_000;
  const days = kind === 'day' ? 30 : 28;
  const list = Array.from({ length: days }, (_, i) => dayOf(now - i * DAY)); // newest first
  const by = store.usageByDay(list.at(-1)!, list[0]!);
  const lines = [`**Usage, last ${kind === 'day' ? '30 days' : '4 weeks'}** (UTC days, newest first; cost estimated from tokens, the Anthropic dashboard has the real bill)`];
  if (kind === 'day') for (const d of list) lines.push(usageLine(d.slice(5), by.get(d)));
  else {
    for (let w = 0; w < 4; w++) {
      const week = list.slice(w * 7, w * 7 + 7);
      lines.push(usageLine(`${week.at(-1)!.slice(5)} to ${week[0]!.slice(5)}`, addUp(week.map((d) => by.get(d)))));
    }
  }
  lines.push(usageLine('Total', addUp(list.map((d) => by.get(d)))).replace(/^- /, '**') .replace(/^\*\*Total:/, '**Total:**'));
  return pack(lines);
}

/** A reply with files (saved screenshots); a list is sent as several messages. */
export interface CommandReply {
  content: string;
  files?: string[];
}
type CommandAnswer = string | CommandReply | (string | CommandReply)[];

interface CommandDeps {
  /** Reads one submission again (null in tests without Discord); returns what to say. */
  retry?: ((submission: number, who: string) => Promise<string>) | null;
  store: Store;
  cfg: BotConfig;
  /** null when GITHUB_TOKEN isn't set on the server. */
  exportNow: (() => Promise<ExportResult>) | null;
  now?: () => number;
  /** The moderator who typed the command. */
  who?: string;
}

/** Answers a slash command. */
export async function runCommand({ name, sub, opts }: CommandCall, d: CommandDeps): Promise<CommandAnswer> {
  const who = d.who ?? 'a moderator';
  const now = d.now?.() ?? Date.now();
  switch (name) {
    case 'help':
      return HELP;
    case 'pending':
      return pending(d);
    case 'approve':
    case 'reject': {
      const picked = (opts.submission ?? '').trim();
      if (name === 'approve' && /^all$/i.test(picked)) return approveAll(d);
      const n = submissionNumber(picked);
      if (!n) return PICK_ONE;
      const changed = d.store.review(n, name === 'approve' ? 'approved' : 'rejected', who);
      return changed ? `#${n}: ${reviewLine(name, who)}` : `Submission #${n} has no monsters that can change (wrong number, or already in a data PR).`;
    }
    case 'pr': {
      if (!d.exportNow) return 'GitHub isn\'t set up on the server yet (GITHUB_TOKEN in /etc/og-bot/env).';
      try {
        const r = await d.exportNow();
        if (!r.count) return 'Nothing approved is waiting, so no PR. Press **Approve** on a submission first.';
        return `${r.count} monster${r.count === 1 ? ' is' : 's are'} on the way into the simulator.`;
      } catch (e) {
        return `The PR failed: ${String((e as Error).message ?? e).slice(0, 300)}`;
      }
    }
    case 'usage':
      return opts.per === 'day' || opts.per === 'week' ? usageByPeriod(d.store, opts.per, now) : usageReport(d.store, d.cfg, now);
    case 'ticket': {
      const n = submissionNumber(opts.submission ?? '');
      return n ? ticketReport(d.store, n) : PICK_ONE;
    }
    case 'retry': {
      const nums = [...(opts.submissions ?? '').matchAll(/#?(\d+)/g)].map((x) => Number(x[1]));
      if (!nums.length) return 'Type the submission numbers, like `12` or `12 13 14`.';
      if (!d.retry) return 'Retrying needs the bot running on the server.';
      const out: string[] = [];
      for (const n of nums) out.push(await d.retry(n, who));
      return out.join('\n');
    }
    case 'texts':
      return [
        '**Texts** (`/text show` to see one, `/text change` to change it). ✏️ = changed from the original.',
        ...TEXT_KEYS.map((k) => `\`${k}\`${getOverrides()[k] !== undefined ? ' ✏️' : ''}: ${DEFAULT_TEXTS[k].where}`),
      ].join('\n');
    case 'text':
      return sub === 'reset' ? resetText(opts.name ?? '', d.store) : showText(opts.name ?? '');
    default:
      return `I don't know \`/${name}\`.\n${HELP}`;
  }
}

const PICK_ONE = 'Pick a submission from the list, or type its number, like `12`.';
const submissionNumber = (t: string) => Number(/^#?(\d+)$/.exec(t.trim())?.[1]) || null;

/** `/approve`, "All waiting monsters": every monster still waiting for a call. */
function approveAll(d: CommandDeps): string[] {
  const waiting = d.store.byReview('pending');
  if (!waiting.length) return ['Nothing is waiting for Approve.'];
  for (const n of new Set(waiting.map((m) => m.submission_id))) d.store.review(n, 'approved', d.who ?? 'a moderator');
  return pack([
    `✅ ${d.who ?? 'a moderator'} approved ${waiting.length} monster${waiting.length === 1 ? '' : 's'}. They go into the next data PR (\`/pr\` to send it now). Not one of these? \`/reject\`.`,
    ...waiting.map((m) => `- #${m.submission_id} ${m.chapter}-${m.wave} ${m.name || '?'}`),
  ]);
}

/** Splits blocks of text into Discord messages (2000 characters each), never cutting a block unless it alone is too long. */
export function pack(blocks: string[], max = 1990): string[] {
  const out: string[] = [];
  let cur = '';
  for (const raw of blocks) {
    const b = raw.length > max ? `${raw.slice(0, max - 1)}…` : raw;
    if (cur && cur.length + 1 + b.length > max) {
      out.push(cur);
      cur = b;
    } else cur = cur ? `${cur}\n${b}` : b;
  }
  if (cur) out.push(cur);
  return out;
}

/** Everything a moderator needs to judge one monster without opening the test link. */
function monsterDetails(store: Store, cfg: BotConfig, row: StoredMonster): string {
  const sub = store.getSubmission(row.submission_id);
  const ticket = sub ? (JSON.parse(sub.state_json) as Ticket) : null;
  const notes = store.itemNotes(row.submission_id);
  let e: ReturnType<typeof toEntry> | null = null;
  try {
    e = toEntry(row, sub?.gauntlet === 1, new Set(), notes);
  } catch {
    /* an entry the loader would refuse: show what we have */
  }
  const read = ticket?.reading?.monsters.find((m) => (m.name ?? '').toLowerCase() === row.name.toLowerCase()) ?? ticket?.reading?.monsters[0];
  const traits = (read?.traits ?? []).map((t) => t.name ?? t.tooltip ?? '?');
  const lines = [
    `**${row.chapter}-${row.wave} ${row.name || '?'}**${e?.grade ? ` (${e.grade})` : ''} · HP ${e?.hp ?? '?'} · Power ${e?.power ?? '?'}${row.power_estimated ? ' (est.)' : ''}${e?.block ? ` · Block ${e.block}` : ''} · #${row.submission_id}${sub ? ` by <@${sub.user_id}>` : ''} · [test](<${monsterLink(cfg.site, row.code)}>)`,
    `Traits: ${traits.length ? traits.join(', ') : 'none read'}`,
  ];
  if (e) {
    lines.push(`Bag: ${e.bag.map((b) => `${b.cells.join('+')} ${b.item}`).join(' · ') || 'empty'}`);
    for (const c of e.custom_items) {
      const stats = [
        c.damage !== undefined ? `${c.damage} dmg` : '',
        c.cooldown !== undefined ? `${c.cooldown} s` : '',
        c.accuracy !== undefined ? `${c.accuracy}% acc` : '',
        c.crit_chance !== undefined ? `${c.crit_chance}% crit` : '',
        c.hits !== undefined ? `${c.hits} hits` : '',
      ].filter(Boolean);
      const text = (c.effect_text ?? '').replace(/\s*\n+\s*/g, ' ');
      lines.push(`- ${c.name} (${[c.rarity, ...c.tags].filter(Boolean).join(', ')})${stats.length ? `: ${stats.join(' · ')}` : ''}${text ? `. ${text}` : ''}`);
      if (c.unclear) lines.push(`  📝 unclear: ${c.unclear}${c.explanation ? ` → ${c.explanation}` : ' (not explained yet)'}`);
    }
  }
  return lines.join('\n');
}

/** `/ticket`: what was sent, said and read, from the server's copy. */
function ticketReport(store: Store, n: number): CommandAnswer {
  const sub = store.getSubmission(n);
  if (!sub) return `No submission #${n}.`;
  const t = JSON.parse(sub.state_json) as Ticket;
  const monsters = store.monstersOf(n);
  const saved = t.pictures.filter((p) => p.file && existsSync(p.file));
  const head = [
    `**Submission #${n}** by <@${sub.user_id}> · ${sub.status}${sub.thread_id ? '' : ' (thread closed)'} · started <t:${Math.round(sub.created_at / 1000)}:f>`,
    `Chapter and round: ${t.cw ? `${t.cw.chapter}-${t.cw.wave}` : '?'} · gauntlet: ${t.gauntlet ? 'yes' : 'no'} · junk: ${t.junk ?? '?'}`,
    `Screenshots: ${t.pictures.length} sent, ${saved.length} saved on the server${t.step.kind === 'cancelled' ? ` · cancelled: ${t.step.reason}` : ''}`,
    ...(t.notes.length ? [`Player said wrong: ${t.notes.join(' / ')}`] : []),
    ...(t.problems?.length ? [`Bot told the player: ${t.problems.join(' / ')}`] : []),
    monsters.length ? `Monsters: ${monsters.map((m) => `${m.chapter}-${m.wave} ${m.name} (${m.review})`).join(', ')}` : 'Monsters: none saved',
    `\`/retry\` ${n} reads it again from the saved screenshots.`,
  ];
  const log = store.ticketLog(n).map((l) => `> **${l.who}:** ${l.text.replace(/\n+/g, ' ').slice(0, 300)}`);
  const blocks = pack([...head, ...(log.length ? ['**Chat**', ...log] : [])]);
  // Discord takes 10 files per message.
  const files = saved.map((p) => p.file!);
  const out: (string | CommandReply)[] = blocks.map((c, i) => (i === blocks.length - 1 && files.length ? { content: c, files: files.slice(0, 10) } : c));
  for (let i = 10; i < files.length; i += 10) out.push({ content: `#${n} screenshots ${i + 1}-${Math.min(files.length, i + 10)}`, files: files.slice(i, i + 10) });
  return out;
}

function pending(d: CommandDeps): string[] {
  const waiting = d.store.byReview('pending');
  const approved = d.store.byReview('approved');
  const list = (rows: typeof waiting) => (rows.length ? rows.map((r) => monsterDetails(d.store, d.cfg, r)) : ['- none']);
  const last = Number(d.store.get(KEY_LAST)) || 0;
  const now = d.now?.() ?? Date.now();
  const nextH = last ? Math.max(0, Math.ceil((last + d.cfg.export.every_hours * 3600_000 - now) / 3600_000)) : 0;
  return pack(
    [
      `**Waiting for Approve / Reject (${waiting.length})**`,
      ...list(waiting),
      `**Approved, not in a PR yet (${approved.length})**`,
      ...list(approved),
      approved.length ? `Next automatic PR in about ${nextH} h, or type \`/pr\`.` : '',
    ].filter(Boolean),
  );
}

const noText = (key: string) => `No text called \`${key}\`. \`/texts\` lists them.`;

function saveTexts(o: Record<string, string>, store: Store) {
  setOverrides(o);
  store.set('texts', JSON.stringify(getOverrides()));
}

function showText(key: string): string {
  if (!isTextKey(key)) return noText(key);
  const changed = getOverrides()[key] !== undefined;
  return [`\`${key}\`: ${DEFAULT_TEXTS[key].where} (max ${DEFAULT_TEXTS[key].max} characters)${changed ? ', changed' : ''}`, block(txt(key)), changed ? `Original:\n${block(DEFAULT_TEXTS[key].text)}` : ''].filter(Boolean).join('\n');
}

function resetText(key: string, store: Store): string {
  if (!isTextKey(key)) return noText(key);
  const o = getOverrides() as Record<string, string>;
  delete o[key];
  saveTexts(o, store);
  return `\`${key}\` is back to the original:\n${block(txt(key))}`;
}

/** The popup of `/text change`, with the text players see now in it; a string when there is no such text. */
export function textModal(key: string) {
  if (!isTextKey(key)) return noText(key);
  const oneLine = key.startsWith('popup.');
  return {
    custom_id: `ogb:text:${key}`,
    title: 'Change a text',
    components: [
      {
        type: 18,
        label: key,
        description: oneLine ? DEFAULT_TEXTS[key].where.slice(0, 100) : 'Start a line with [gauntlet] to show it only for gauntlets',
        component: { type: 4, custom_id: 'text', style: oneLine ? 1 : 2, required: true, max_length: DEFAULT_TEXTS[key].max, value: txt(key) },
      },
    ],
  };
}

export const parseTextModal = (customId: string) => /^ogb:text:([\w.]+)$/.exec(customId)?.[1] ?? null;

/** What was typed in that popup. */
export function changeText(key: string, value: string, store: Store): string {
  if (!isTextKey(key)) return noText(key);
  const bad = checkText(key, value);
  if (bad) return `Not changed. ${bad}`;
  saveTexts({ ...getOverrides(), [key]: value.trim() }, store);
  return `Changed \`${key}\`. Players see this from now on:\n${block(txt(key))}`;
}

const block = (t: string) => `\`\`\`\n${t.replace(/```/g, "'''")}\n\`\`\``;

const DAMAGED_TEXTS = 'texts:damaged';

/** Loads the moderators' text changes saved in the database. Damaged ones are kept under another key: the next `/text change` writes over them. */
export function loadTexts(store: Store, log: (msg: string) => void) {
  const saved = store.get('texts') ?? '{}';
  try {
    setOverrides(JSON.parse(saved) as Record<string, string>);
  } catch (e) {
    setOverrides({});
    store.set(DAMAGED_TEXTS, saved);
    log(`The moderators' saved texts are damaged (${errorText(e)}), so the original texts show. Kept in the database under ${DAMAGED_TEXTS}.`);
  }
}
