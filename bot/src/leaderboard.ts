/**
 * The suggestion leaderboard (owner, 2026-12-24): how many suggestions each player had approved. Discord-free;
 * leaderboard-discord.ts reads the forum and the audit log.
 *
 * A suggestion counts as approved when the bot's 👍 is on it (it shipped), when the owner's 👍 is on it
 * (config suggestions.leaderboard.count_owner_thumb), or when the owner deleted the post. Every post is remembered with its
 * author, so the tally survives `!clear-suggestions` and doesn't depend on Discord's audit log, which only keeps 45 days.
 */
import { pack } from './mod';
import type { Store, SuggestionPost } from './store';

/** How long Discord keeps audit log entries. */
export const AUDIT_DAYS = 45;

/** A post that is in the forum now. */
export interface LivePost {
  id: string;
  title: string;
  authorId: string | null;
  /** The bot's or the owner's 👍 is on it. Null when it couldn't be read this time. */
  approved: boolean | null;
}

/** A deleted thread from the audit log. */
export interface DeletedPost {
  /** The audit log entry, to know where to go on next time. */
  entryId: string;
  id: string;
  title: string;
  deletedBy: string | null;
}

export interface LeaderboardSource {
  live(): Promise<LivePost[]>;
  /** Public threads deleted since that entry, oldest first; null means as far back as Discord goes. */
  deletedSince(entryId: string | null): Promise<DeletedPost[]>;
  /** Who started these threads, as far as the audit log still knows. */
  authorsOf(ids: ReadonlySet<string>): Promise<Map<string, string>>;
}

const KEY_LAST = 'leaderboard:last_audit_entry';

/** Brings the remembered posts up to date. A failing audit log is tried again from the same place next time. */
export async function syncLeaderboard(store: Store, src: LeaderboardSource, ownerIds: readonly string[]): Promise<void> {
  for (const p of await src.live()) store.saveSuggestion(p);
  const deleted = await src.deletedSince(store.get(KEY_LAST));
  const byOwner = deleted.filter((d) => d.deletedBy !== null && ownerIds.includes(d.deletedBy));
  const nameless = new Set(byOwner.filter((d) => !store.suggestion(d.id)?.author_id).map((d) => d.id));
  const authors = nameless.size ? await src.authorsOf(nameless) : new Map<string, string>();
  for (const d of byOwner) store.saveSuggestion({ id: d.id, title: d.title, authorId: authors.get(d.id) ?? null, approved: true, deleted: true });
  const last = deleted.at(-1);
  if (last) store.set(KEY_LAST, last.entryId);
}

export interface Standing {
  userId: string;
  approved: number;
}

/** Most approved first. `skip`: people who don't compete (the owner). */
export function standings(store: Store, skip: readonly string[]): Standing[] {
  const total = new Map(store.suggestionExtras().map((e) => [e.user_id, e.extra]));
  for (const p of store.suggestions()) if (p.approved && p.author_id) total.set(p.author_id, (total.get(p.author_id) ?? 0) + 1);
  return [...total]
    .filter(([id, n]) => n > 0 && !skip.includes(id))
    .map(([userId, approved]) => ({ userId, approved }))
    .sort((a, b) => b.approved - a.approved || (a.userId < b.userId ? -1 : 1));
}

const MEDALS = ['🥇', '🥈', '🥉'];
const escape = (t: string) => t.replace(/([\\*_~`|>#[\]()<@:-])/g, '\\$1');

/**
 * The message in the leaderboard channel. Plain names, so nobody is pinged. People with the same count share one line, and
 * it only gets a medal when they all fit on the podium: four people tied for third are not four third places.
 */
export function leaderboardView(list: readonly Standing[], names: ReadonlyMap<string, string>, show: number, now: number): string {
  const shown = list.slice(0, show);
  const lines = [...new Set(shown.map((s) => s.approved))].map((approved) => {
    const place = list.findIndex((s) => s.approved === approved);
    const tied = list.filter((s) => s.approved === approved).length;
    const who = shown.filter((s) => s.approved === approved).map((s) => `**${escape(names.get(s.userId) ?? 'Unknown player')}**`);
    const medal = place + tied <= MEDALS.length ? `${MEDALS[place]} ` : '';
    return `${medal}${who.join(', ')}: ${approved}${tied > 1 ? ' each' : ''}`;
  });
  return pack([
    '# 🏆 Suggestion leaderboard',
    'How many of your suggestions were approved.',
    '',
    ...(lines.length ? lines : ['Nobody yet. Post your idea in the suggestions forum!']),
    '',
    `Updated <t:${Math.round(now / 1000)}:R>`,
  ])[0]!;
}

/** `!leaderboard`: what the count is made of, for the moderators to check. */
export function leaderboardReport(store: Store, skip: readonly string[], names: ReadonlyMap<string, string>, channelId: string | null): string[] {
  const counted = store.suggestions().filter((p) => p.approved);
  const nameOf = (id: string) => escape(names.get(id) ?? id);
  const line = (p: SuggestionPost) => `- \`${p.id}\` ${escape(p.title.slice(0, 80)) || '(no title)'}`;
  const unknown = counted.filter((p) => !p.author_id);
  const gone = counted.filter((p) => p.author_id && p.deleted);
  return pack([
    channelId ? `**Suggestion leaderboard** (shown in <#${channelId}>)` : '**Suggestion leaderboard**: not shown anywhere yet. Type `!leaderboard #channel` to pick its channel.',
    ...standings(store, skip).map((s) => `- ${nameOf(s.userId)}: ${s.approved}`),
    ...(gone.length ? [`**Deleted posts I counted (${gone.length})**. Not a suggestion? \`!credit <post number> nobody\``, ...gone.map((p) => `${line(p)}: ${nameOf(p.author_id!)}`)] : []),
    ...(unknown.length ? [`**Deleted posts whose author I can't find (${unknown.length})**. Know who it was? \`!credit <post number> @player\``, ...unknown.map(line)] : []),
    `Discord only remembers deleted posts for ${AUDIT_DAYS} days. For older ones, add a number: \`!credit @player 3\``,
  ]);
}

/** `!leaderboard all`: every player with every suggestion that counts for them. */
export function leaderboardDetails(store: Store, skip: readonly string[], names: ReadonlyMap<string, string>): string[] {
  const counted = store.suggestions().filter((p) => p.approved);
  const extras = new Map(store.suggestionExtras().map((e) => [e.user_id, e.extra]));
  const list = standings(store, skip);
  if (!list.length) return ['Nobody has an approved suggestion yet.'];
  return pack([
    `**Every approved suggestion** (${list.length} player${list.length === 1 ? '' : 's'}). Wrong one? \`!credit <post number> nobody\` or \`!credit <post number> @player\``,
    ...list.flatMap((s) => [
      `**${escape(names.get(s.userId) ?? s.userId)}: ${s.approved}**`,
      ...counted.filter((p) => p.author_id === s.userId).map((p) => `- ${escape(p.title.slice(0, 80)) || '(no title)'} \`${p.id}\``),
      ...(extras.get(s.userId) ? [`- ${extras.get(s.userId)} added by hand`] : []),
    ]),
  ]);
}

/** `!credit`: fills in what Discord no longer knows. */
export function creditCommand(rest: string, store: Store): { text: string; changed: boolean } {
  const no = (text: string) => ({ text, changed: false });
  const post = /^(\d{15,25})\s+(?:<@!?(\d{5,25})>|(nobody))$/i.exec(rest.trim());
  if (post) {
    const [, id, user, nobody] = post;
    if (!store.suggestion(id!)) return no(`I don't know a post \`${id}\`. \`!leaderboard\` lists them.`);
    store.creditSuggestion(id!, nobody ? null : user!);
    return { text: nobody ? `\`${id}\` no longer counts.` : `\`${id}\` now counts for <@${user}>.`, changed: true };
  }
  const extra = /^<@!?(\d{5,25})>\s+(\d{1,3})$/.exec(rest.trim());
  if (extra) {
    store.setSuggestionExtra(extra[1]!, Number(extra[2]));
    return { text: `<@${extra[1]}> gets ${extra[2]} on top of the posts I know about (this replaces any number you added before).`, changed: true };
  }
  return no('Use `!credit <post number> @player`, `!credit <post number> nobody` or `!credit @player 3`.');
}
