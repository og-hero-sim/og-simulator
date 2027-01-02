/** What the Discord side of the bot works with: the client, the channels and the other parts (made in main.ts). */
import type { Client, TextChannel, ThreadChannel } from 'discord.js';
import type { AskClaude } from './ask-claude';
import type { Waker } from './wake';
import type { GitHub } from './github';
import type { Ladder } from './ladder';
import type { CommandReply } from './mod';
import type { Deps } from './pipeline';
import type { Puzzles } from './puzzles-discord';
import type { SuggestionForum } from './suggestions-discord';
import type { VideoSubmissions } from './videos-discord';

export interface BotContext extends Deps {
  client: Client;
  listingChannelId: string;
  modChannelId: string | null;
  log: (msg: string) => void;
  /** null when GITHUB_TOKEN isn't set: approved monsters wait on the server. */
  github?: GitHub | null;
  /** null when SUGGESTIONS_FORUM_ID isn't set: `/suggestions` says so. */
  suggestionsForum?: SuggestionForum | null;
  /** The video submissions forum. */
  videos?: VideoSubmissions | null;
  /** The ask-claude channel. */
  ask?: AskClaude | null;
  /** Wakes Claude for new posts and replies in the suggestions forum (null: not set up). */
  waker?: Pick<Waker, 'soon'> | null;
  /** The placement puzzles (`/submit`, `/puzzles`). */
  puzzles?: Puzzles | null;
  /** The build ladder (`/ladder`), and whether its results reach the site. */
  ladder?: Ladder | null;
  ladderPublished?: boolean;
}

/** #mod-channel and the server log (both never throw). */
export interface Reporter {
  mod(text: string, components?: unknown[], ping?: string[]): Promise<boolean>;
  error(where: string, e: unknown): Promise<void>;
}

/** Sends one message of an answer to a slash command. */
export type Say = (msg: CommandReply | { content: string; components?: unknown[]; files?: unknown[]; allowedMentions?: { parse: []; users: string[] } }) => Promise<unknown>;

/** Where a submission runs: a private thread (ones opened before 2026-12-24 have a channel of their own, until they're finished). */
export type Room = TextChannel | ThreadChannel;
