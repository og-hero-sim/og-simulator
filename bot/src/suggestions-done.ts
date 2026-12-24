/**
 * Finished suggestions (owner, 2026-12-24). When a suggestion ships, a GitHub workflow answers in its post with "Done!"
 * through a webhook (tools/discord-suggestion-replies.ts). A webhook can't react, so the bot does: its own 👍 on the
 * post means finished. `!suggestions` leaves those posts out, and `!clear-suggestions` lists them, lets the owner untick
 * any to keep, and deletes the rest.
 *
 * Discord-free like suggestions.ts; suggestions-discord.ts does the reading, reacting and deleting.
 */
import { buttonRows } from './ui';

/** How the workflow's reply starts (a test keeps this in step with replyMessage in tools/discord-suggestion-replies.ts). */
const DONE_REPLY = /^✅ \*\*Done!\*\* This suggestion is in the simulator/;

/** The "Done!" reply: only from a webhook, so nobody can finish a post by typing it. */
export const isDoneReply = (m: { webhookId: string | null; content: string }) => !!m.webhookId && DONE_REPLY.test(m.content);

export interface FinishedPost {
  id: string;
  title: string;
  url: string;
}

/** Discord: 25 choices per menu, 5 rows per message, one of them for the buttons. */
const PER_MENU = 25;
export const MAX_LISTED = 4 * PER_MENU;

export const CLEAR = { menu: (n: number) => `ogb:clear:menu:${n}`, delete: 'ogb:clear:delete', cancel: 'ogb:clear:cancel' };

/** An open `!clear-suggestions` list: what's on it and what is still ticked. */
export interface ClearList {
  /** Who typed the command: only they can answer it. */
  userId: string;
  posts: FinishedPost[];
  /** Finished posts that didn't fit on this list. */
  more: number;
  ticked: Set<string>;
}

export function newClearList(userId: string, found: readonly FinishedPost[]): ClearList {
  const posts = found.slice(0, MAX_LISTED);
  return { userId, posts, more: found.length - posts.length, ticked: new Set(posts.map((p) => p.id)) };
}

const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
const count = (n: number) => `${n} post${n === 1 ? '' : 's'}`;

/** The list with its menus (everything ticked at first) and the Delete button. */
export function clearView(l: ClearList) {
  const menus = [];
  for (let i = 0; i * PER_MENU < l.posts.length; i++) {
    const part = l.posts.slice(i * PER_MENU, (i + 1) * PER_MENU);
    const options = part.map((p) => ({ label: cut(p.title.trim() || '(no title)', 100), value: p.id, default: l.ticked.has(p.id) }));
    menus.push({ type: 1, components: [{ type: 3, custom_id: CLEAR.menu(i), placeholder: 'None of these', min_values: 0, max_values: part.length, options }] });
  }
  const n = l.ticked.size;
  const kept = l.posts.filter((p) => !l.ticked.has(p.id));
  const lines = [
    `**Finished suggestions: ${n} of ${l.posts.length} ticked to delete.** Open the list to untick any you want to keep.`,
    ...(l.more ? [`${count(l.more)} more didn't fit: run \`!clear-suggestions\` again after this.`] : []),
    'Deleting removes the whole post with its messages and pictures, and can\'t be undone.',
    ...(kept.length ? [`Keeping: ${kept.map((p) => cut(p.title.trim() || '(no title)', 60)).join(', ')}`] : []),
  ];
  return {
    content: cut(lines.join('\n'), 2000),
    components: [
      ...menus,
      ...buttonRows({ type: 2, style: 4, label: `Delete ${count(n)}`, custom_id: CLEAR.delete, disabled: n === 0 }, { type: 2, style: 2, label: 'Cancel', custom_id: CLEAR.cancel, disabled: false }),
    ],
  };
}

/** A menu was closed: its part of the list now has exactly these ticked. */
export function setTicks(l: ClearList, menu: number, values: readonly string[]): void {
  for (const p of l.posts.slice(menu * PER_MENU, (menu + 1) * PER_MENU)) {
    if (values.includes(p.id)) l.ticked.add(p.id);
    else l.ticked.delete(p.id);
  }
}

/** Deletes the ticked posts and says what happened to each that stayed. */
export async function clearTicked(l: ClearList, remove: (id: string) => Promise<'deleted' | 'not finished'>): Promise<string> {
  let deleted = 0;
  const stayed: string[] = [];
  for (const p of l.posts) {
    if (!l.ticked.has(p.id)) continue;
    try {
      if ((await remove(p.id)) === 'deleted') deleted++;
      else stayed.push(`- ${cut(p.title, 80)}: kept, my reaction is no longer on it`);
    } catch (e) {
      stayed.push(`- ${cut(p.title, 80)}: ${cut(String((e as Error)?.message ?? e), 120)}`);
    }
  }
  return cut([`🗑️ Deleted ${count(deleted)}.`, ...(stayed.length ? [`Not deleted (${stayed.length}):`, ...stayed] : [])].join('\n'), 2000);
}
