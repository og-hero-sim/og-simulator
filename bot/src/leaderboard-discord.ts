/** The suggestion leaderboard, Discord side: the audit log, players' names and the message in its channel (rules: leaderboard.ts). */
import { AuditLogEvent, ChannelType, type Client, type ForumChannel, type Guild, type GuildAuditLogsEntry, type TextChannel } from 'discord.js';
import type { DeletedPost, LeaderboardSource } from './leaderboard';
import type { SuggestionForum } from './suggestions-discord';

/** Entries of one kind, newest first, for as long as the caller keeps reading. */
async function* entries(guild: Guild, type: AuditLogEvent): AsyncGenerator<GuildAuditLogsEntry> {
  let before: string | undefined;
  for (;;) {
    const page = [...(await guild.fetchAuditLogs({ type, limit: 100, ...(before ? { before } : {}) })).entries.values()];
    yield* page as GuildAuditLogsEntry[];
    if (page.length < 100) return;
    before = page.at(-1)!.id;
  }
}

const oldValue = (e: GuildAuditLogsEntry, key: string) => (e.changes as { key: string; old?: unknown }[]).find((c) => c.key === key)?.old;

/** Reads the forum and the server's audit log (needs View Audit Log). */
export function discordLeaderboard(client: Client, forum: SuggestionForum, ownerIds: readonly string[], ownerThumb: boolean): LeaderboardSource {
  const guild = async () => ((await client.channels.fetch(forum.id)) as ForumChannel).guild;
  return {
    live: () => forum.approvals(ownerThumb ? ownerIds : []),

    async deletedSince(entryId) {
      const out: DeletedPost[] = [];
      for await (const e of entries(await guild(), AuditLogEvent.ThreadDelete)) {
        if (entryId !== null && BigInt(e.id) <= BigInt(entryId)) break;
        // The entry doesn't say which channel the thread was in. Forum posts are public threads; submissions are private.
        const type = oldValue(e, 'type');
        if (!e.targetId || (type !== undefined && type !== ChannelType.PublicThread)) continue;
        out.push({ entryId: e.id, id: e.targetId, title: String(oldValue(e, 'name') ?? ''), deletedBy: e.executorId });
      }
      return out.reverse();
    },

    async authorsOf(ids) {
      const found = new Map<string, string>();
      for await (const e of entries(await guild(), AuditLogEvent.ThreadCreate)) {
        // A post of the bot's own was made for a player, and only the deleted post said for whom.
        if (e.targetId && e.executorId && e.executorId !== client.user?.id && ids.has(e.targetId)) found.set(e.targetId, e.executorId);
        if (found.size === ids.size) break;
      }
      return found;
    },
  };
}

/** The names players go by on the server; someone who left keeps their Discord name. */
export async function namesOf(client: Client, forumId: string, ids: readonly string[]): Promise<Map<string, string>> {
  const { guild } = (await client.channels.fetch(forumId)) as ForumChannel;
  const out = new Map<string, string>();
  for (const id of ids) {
    const name = await guild.members.fetch(id).then((m) => m.displayName).catch(() => client.users.fetch(id).then((u) => u.displayName).catch(() => null));
    if (name) out.set(id, name);
  }
  return out;
}

/** Edits the leaderboard's message, or posts it when there is none. Returns the message's id. */
export async function showLeaderboard(client: Client, channelId: string, messageId: string | null, content: string): Promise<string> {
  const ch = (await client.channels.fetch(channelId)) as TextChannel;
  const msg = { content, allowedMentions: { parse: [] as never[] } };
  const old = messageId ? await ch.messages.fetch(messageId).catch((e: { code?: number }) => {
    if (e.code === 10008) return null; // deleted: post a new one
    throw e;
  }) : null;
  return (old ? await old.edit(msg) : await ch.send(msg)).id;
}
