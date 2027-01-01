/** Which Discord permissions the bot and the players need in its channels, and which of them are missing. */
import { PermissionFlagsBits, type TextChannel } from 'discord.js';
import type { BotContext } from './bot-context';

/** What the bot needs in the listing channel, by the names Discord's settings use. */
const BOT_NEEDS: [bigint, string][] = [
  [PermissionFlagsBits.ViewChannel, 'View Channel'],
  [PermissionFlagsBits.SendMessages, 'Send Messages'],
  [PermissionFlagsBits.EmbedLinks, 'Embed Links'],
  [PermissionFlagsBits.AttachFiles, 'Attach Files'],
  [PermissionFlagsBits.ReadMessageHistory, 'Read Message History'],
  [PermissionFlagsBits.CreatePrivateThreads, 'Create Private Threads'],
  [PermissionFlagsBits.SendMessagesInThreads, 'Send Messages in Threads'],
  [PermissionFlagsBits.ManageThreads, 'Manage Threads'],
];

/** What the bot needs in the suggestions forum. */
const FORUM_NEEDS: [bigint, string][] = [
  [PermissionFlagsBits.ViewChannel, 'View Channel'],
  [PermissionFlagsBits.ReadMessageHistory, 'Read Message History'],
  [PermissionFlagsBits.AddReactions, 'Add Reactions'],
  [PermissionFlagsBits.ManageThreads, 'Manage Posts'],
];

/** What the bot needs in the video submissions forum. */
export const VIDEO_NEEDS = FORUM_NEEDS.slice(0, 3);

/** What a player needs there to answer in their thread (a thread takes its permissions from its channel). */
export const PLAYER_NEEDS: [bigint, string][] = [
  [PermissionFlagsBits.SendMessagesInThreads, 'Send Messages in Threads'],
  [PermissionFlagsBits.AttachFiles, 'Attach Files'],
  [PermissionFlagsBits.ReadMessageHistory, 'Read Message History'],
];

export const lacking = (has: { has: (bit: bigint) => boolean } | null | undefined, needs: [bigint, string][]) =>
  has ? needs.filter(([bit]) => !has.has(bit)).map(([, name]) => name) : [];

/** What the bot still needs in the listing channel for submission threads (names as in Discord's settings). */
export async function missingPermissions(ctx: BotContext): Promise<string[]> {
  const listing = (await ctx.client.channels.fetch(ctx.listingChannelId).catch(() => null)) as TextChannel | null;
  const me = ctx.client.user;
  return listing && me ? lacking(listing.permissionsFor(me), BOT_NEEDS) : [];
}

/** The same for the suggestions forum (marking and deleting finished posts). */
export async function missingInForum(ctx: BotContext): Promise<string[]> {
  const id = ctx.suggestionsForum?.id;
  const forum = id ? ((await ctx.client.channels.fetch(id).catch(() => null)) as TextChannel | null) : null;
  const me = ctx.client.user;
  return forum && me ? lacking(forum.permissionsFor(me), FORUM_NEEDS) : [];
}
