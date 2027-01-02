/**
 * Discord glue: every button, popup, message and slash command comes in here and goes to its part (submissions in tickets-discord.ts,
 * the suggestions forum in suggestion-board.ts, puzzles, videos, the ladder). Also the moderators' buttons and what #mod-channel is told.
 */
import {
  type AutocompleteInteraction,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Message,
  MessageFlags,
  type ModalSubmitInteraction,
  PermissionFlagsBits,
  type StringSelectMenuInteraction,
  type TextChannel,
} from 'discord.js';
import { BUILD_MENU, buildList, buildView, suggestBuilds } from './arena-builds';
import type { BotContext, Say } from './bot-context';
import { BUILDS, COMMANDS, type CommandCall, SUBMIT, suggest } from './commands';
import { VIDEO_NEEDS, lacking, missingInForum, missingPermissions } from './discord-permissions';
import { exportApproved, exportDue } from './exporter';
import { ladderCommand, suggestLadder } from './ladder-discord';
import { type ModAction, changeText, explainLine, explainModal, loadTexts, parseExplainModal, parseModButton, parseTextModal, reviewButtons, reviewLine, runCommand, textModal, withoutReviewLines } from './mod';
import { SuggestionBoard } from './suggestion-board';
import { CLEAR } from './suggestions-done';
import { suggestedBy } from './suggested-by';
import { Tickets } from './tickets-discord';
import { errorText } from './words';

export class Bot {
  private tickets: Tickets;
  private board: SuggestionBoard;

  constructor(private ctx: BotContext) {
    loadTexts(ctx.store, ctx.log);
    this.tickets = new Tickets(ctx, this);
    this.board = new SuggestionBoard(ctx, this);
  }

  // What main.ts calls at the start and on its timers.
  refreshListing = () => this.tickets.refreshListing();
  sweepIdle = (now?: number) => this.tickets.sweepIdle(now);
  closeDue = (now?: number) => this.tickets.closeDue(now);
  retry = (n: number, who: string) => this.tickets.retry(n, who);
  catchUpSuggestions = () => this.board.catchUpSuggestions();
  updateLeaderboard = () => this.board.updateLeaderboard();
  copySuggestions: SuggestionBoard['copySuggestions'] = (say) => this.board.copySuggestions(say);
  onThreadDelete = (channel: { parentId?: string | null }) => this.board.onThreadDelete(channel);
  onClear = (i: ButtonInteraction | StringSelectMenuInteraction) => this.board.onClear(i);

  // ------------------------------------------------------------------ entry points

  async onButton(i: ButtonInteraction): Promise<void> {
    if (i.customId.startsWith('ogp:')) return this.ctx.puzzles?.onButton(i);
    if (i.customId === CLEAR.delete || i.customId === CLEAR.cancel) return this.onClear(i);
    const mb = parseModButton(i.customId);
    if (mb) return this.onModButton(i, mb);
    return this.tickets.onButton(i);
  }

  async onModal(i: ModalSubmitInteraction): Promise<void> {
    const explained = parseExplainModal(i.customId);
    if (explained) return this.onExplain(i, explained);
    const changed = parseTextModal(i.customId);
    if (changed) {
      if (this.inModChannel(i)) await i.reply({ content: changeText(changed, i.fields.getTextInputValue('text'), this.ctx.store).slice(0, 2000), allowedMentions: { parse: [] } });
      return;
    }
    return this.tickets.onModal(i);
  }

  async onMessage(m: Message): Promise<void> {
    const finished = this.board.onMessage(m);
    if (finished) return finished;
    const inForum = !m.system && !!this.ctx.suggestionsForum?.has(m.channel as { parentId?: string | null });
    // A post made for a player from #ask-claude is news like a player's own.
    if (inForum && m.author.id === this.ctx.client.user?.id && suggestedBy(m.content)) return this.ctx.waker?.soon('suggestions');
    if (m.author.bot) return;
    if (this.ctx.videos?.onMessage(m)) return;
    if (inForum) return this.ctx.waker?.soon('suggestions');
    if (await this.ctx.ask?.onMessage(m)) return;
    return this.tickets.onMessage(m);
  }

  /** Tells Discord which slash commands there are. Guild commands show up at once. */
  async registerCommands(): Promise<void> {
    const { client, modChannelId } = this.ctx;
    if (!modChannelId) return;
    try {
      const ch = (await client.channels.fetch(modChannelId)) as TextChannel;
      await client.application!.commands.set([...COMMANDS, SUBMIT, BUILDS], ch.guildId);
    } catch (e) {
      const denied = (e as { code?: number }).code === 50001;
      await this.error('setting up the slash commands', denied ? 'Discord refused. Add me to the server again with the invite link in bot/README.md (nothing is lost)' : e);
    }
  }

  /** Slash commands show in every channel to people with Manage Threads, but only work in #mod-channel. */
  private inModChannel(i: { channelId: string | null }) {
    return !!this.ctx.modChannelId && i.channelId === this.ctx.modChannelId;
  }

  /** Server admins and the owner. Discord hides the command from others too, but a server can change that setting. */
  private isAdmin(i: { user: { id: string }; memberPermissions: { has: (p: bigint) => boolean } | null }) {
    return !!i.memberPermissions?.has(PermissionFlagsBits.Administrator) || this.ctx.cfg.suggestions.reviewer_ids.includes(i.user.id);
  }

  /** The list Discord shows while a moderator types. */
  async onAutocomplete(i: AutocompleteInteraction): Promise<void> {
    const box = i.options.getFocused(true);
    if (i.commandName === BUILDS.name) return void (await i.respond(suggestBuilds(this.ctx.data, String(box.value))));
    if (!this.inModChannel(i)) return void (await i.respond([]));
    if (i.commandName === 'ladder') return void (await i.respond(this.ctx.ladder && this.isAdmin(i) ? suggestLadder(this.ctx.ladder, String(box.value)) : []));
    await i.respond(suggest(this.ctx.store, { name: i.commandName, sub: i.options.getSubcommand(false) }, box.name, String(box.value)));
  }

  /** A slash command. Everybody in #mod-channel sees the answer. */
  async onCommand(i: ChatInputCommandInteraction): Promise<void> {
    if (i.commandName === SUBMIT.name) return this.ctx.puzzles?.onSubmit(i);
    if (i.commandName === BUILDS.name) {
      const pick = i.options.getString('build');
      const { data, cfg } = this.ctx;
      return void (await i.reply({ ...((pick && buildView(data, cfg.site, pick)) || buildList(data, pick ?? '')), flags: MessageFlags.Ephemeral } as never));
    }
    if (!this.inModChannel(i)) {
      const where = this.ctx.modChannelId ? `Use this in <#${this.ctx.modChannelId}>.` : 'No MOD_CHANNEL_ID is set on the server.';
      return void (await i.reply({ content: where, flags: MessageFlags.Ephemeral }));
    }
    if (i.commandName === 'ladder' && !this.isAdmin(i)) return void (await i.reply({ content: 'Only server admins can use this.', flags: MessageFlags.Ephemeral }));
    const sub = i.options.getSubcommand(false);
    const boxes = sub ? (i.options.data[0]?.options ?? []) : i.options.data;
    const call: CommandCall = { name: i.commandName, sub, opts: Object.fromEntries(boxes.map((o) => [o.name, String(o.value)])) };
    if (call.name === 'text' && sub === 'change') {
      // A popup has to be the first answer.
      const modal = textModal(call.opts.name ?? '');
      return void (typeof modal === 'string' ? await i.reply({ content: modal, flags: MessageFlags.Ephemeral }) : await i.showModal(modal as never));
    }
    // Discord waits 3 seconds for a first answer; after this it waits 15 minutes.
    await i.deferReply();
    const ch = i.channel as TextChannel;
    let first = true;
    const say: Say = async (msg) => {
      const send = { allowedMentions: { parse: [] }, ...msg, content: msg.content.slice(0, 2000) };
      if (!first) return ch.send(send as never);
      first = false;
      // Took more than 15 minutes: the answer still goes in the channel.
      return i.editReply(send as never).catch(() => ch.send(send as never));
    };
    try {
      await this.answer(call, i.user, say);
    } catch (e) {
      await this.error(`running /${[call.name, sub].filter(Boolean).join(' ')}`, e);
      if (first) await say({ content: 'Something went wrong (see the error in this channel).' });
    }
  }

  private async answer(call: CommandCall, user: { id: string; username: string }, say: Say): Promise<void> {
    if (call.name === 'puzzles') return this.puzzleCommand(call, user.id, say);
    if (call.name === 'ladder') {
      const { ladder, data } = this.ctx;
      const parts = ladder ? ladderCommand(call, { ladder, data, who: user.id, published: !!this.ctx.ladderPublished }) : ['The build ladder is off.'];
      for (const content of parts) await say({ content });
      return;
    }
    if (call.name === 'suggestions') return this.board.exportFile(say);
    if (call.name === 'clear-suggestions') return this.board.listFinished(user.id, say);
    if (call.name === 'leaderboard' || call.name === 'credit') return this.board.leaderboardCommand(call, say);
    const answer = await runCommand(call, { store: this.ctx.store, cfg: this.ctx.cfg, exportNow: this.exportNow(), who: user.username, retry: (n, who) => this.retry(n, who) });
    for (const part of Array.isArray(answer) ? answer : [answer]) await say(typeof part === 'string' ? { content: part } : part);
    if (call.name === 'approve' || call.name === 'reject') await this.refreshListing().catch((e) => this.error('updating the listing', e));
  }

  /** `/puzzles …`. */
  private async puzzleCommand({ sub, opts }: CommandCall, userId: string, say: Say): Promise<void> {
    const puzzles = this.ctx.puzzles;
    if (!puzzles) return void (await say({ content: 'The puzzles are off.' }));
    if (sub === 'entries') return void (await say(await puzzles.entries()));
    const { guild } = (await this.ctx.client.channels.fetch(this.ctx.modChannelId!)) as TextChannel;
    await say(await puzzles.setup(guild, userId, opts.officials ?? null));
  }

  // ------------------------------------------------------------------ #mod-channel

  /** Posts in #mod-channel. Never throws; a failure goes to the server log with the reason (it used to vanish). */
  async mod(text: string, components: unknown[] = [], ping: string[] = []): Promise<boolean> {
    if (!this.ctx.modChannelId) {
      this.ctx.log(`(no MOD_CHANNEL_ID) ${text}`);
      return false;
    }
    try {
      const ch = (await this.ctx.client.channels.fetch(this.ctx.modChannelId)) as TextChannel | null;
      if (!ch || typeof ch.send !== 'function') throw new Error('not a text channel the bot can see');
      await ch.send({ content: text.slice(0, 2000), components, allowedMentions: { parse: [], ...(ping.length ? { users: ping } : {}) } } as never);
      return true;
    } catch (e) {
      this.ctx.log(`Can't post in MOD_CHANNEL_ID ${this.ctx.modChannelId}: ${(e as Error).message ?? e}. Check the id and that the bot can View Channel + Send Messages there.`);
      return false;
    }
  }

  private recentErrors = new Map<string, number>();

  /** An error: to the server log in full, and to #mod-channel in short (the same one at most every 10 minutes). */
  async error(where: string, e: unknown, now = Date.now()): Promise<void> {
    const msg = errorText(e).split('\n')[0]!.slice(0, 400);
    this.ctx.log(`${where}: ${(e as Error)?.stack ?? e}`);
    const key = `${where}|${msg}`;
    const last = this.recentErrors.get(key);
    if (last !== undefined && now - last < 10 * 60_000) return;
    this.recentErrors.set(key, now);
    await this.mod(`⚠️ Error while ${where}: ${msg}`);
  }

  /** Says hello in #mod-channel after a start or an update, so it's easy to see that the channel works. */
  async announceStart(): Promise<void> {
    const cant = await missingPermissions(this.ctx);
    if (cant.length) await this.mod(`⚠️ Submissions won't work until I have these permissions in <#${this.ctx.listingChannelId}>: **${cant.join(', ')}**`);
    const forumCant = await missingInForum(this.ctx);
    if (forumCant.length) await this.mod(`⚠️ I can't mark or clear finished suggestions until I have these permissions in <#${this.ctx.suggestionsForum!.id}>: **${forumCant.join(', ')}**`);
    const videos = this.ctx.videos?.forum();
    const videoCant = videos ? lacking(videos.permissionsFor(this.ctx.client.user!), VIDEO_NEEDS) : [];
    if (videoCant.length) await this.mod(`⚠️ I can't save video submissions until I have these permissions in <#${videos!.id}>: **${videoCant.join(', ')}**`);
    await this.mod(`🟢 Bot started on \`${this.ctx.cfg.claude.model}\`${this.ctx.github ? '' : ' (no GitHub token: data PRs are off)'}. Type \`/help\` for commands, \`/usage\` for cost.`);
  }

  // ------------------------------------------------------------------ moderators

  private async onModButton(i: ButtonInteraction, b: { submission: number; action: ModAction }) {
    // Only in the private mod channel: whoever can see it is a moderator.
    if (!this.ctx.modChannelId || i.channelId !== this.ctx.modChannelId) return;
    const who = i.user.username;
    if (b.action === 'explain') {
      const notes = this.ctx.store.itemNotes(b.submission);
      if (!notes.length) return void (await i.reply({ content: 'No unclear text on this submission.', flags: MessageFlags.Ephemeral }));
      return void (await i.showModal(explainModal(b.submission, notes) as never));
    }
    const changed = this.ctx.store.review(b.submission, b.action === 'approve' ? 'approved' : b.action === 'reject' ? 'rejected' : 'pending', who);
    if (!changed) return void (await i.reply({ content: 'Nothing to change: these monsters are already in a data PR.', flags: MessageFlags.Ephemeral }));
    const state = b.action === 'approve' ? 'approved' : b.action === 'reject' ? 'rejected' : 'pending';
    const base = withoutReviewLines(i.message.content).trimEnd();
    const notes = this.ctx.store.itemNotes(b.submission);
    const lines = [base, explainLine(notes), reviewLine(b.action, who)].filter(Boolean).join('\n');
    await i.update({ content: lines.slice(0, 2000), components: reviewButtons(b.submission, state, notes.length), allowedMentions: { parse: [] } } as never);
    // A rejection (or undoing one) changes which chapter-waves count as documented.
    await this.refreshListing().catch((e) => this.error('updating the listing', e));
  }

  /** A moderator's explanations of unclear item text: saved, and written into the data PR next to the item. */
  private async onExplain(i: ModalSubmitInteraction, submission: number) {
    if (!this.ctx.modChannelId || i.channelId !== this.ctx.modChannelId) return;
    const notes = this.ctx.store.itemNotes(submission).slice(0, 5);
    notes.forEach((n, k) => {
      let v = '';
      try {
        v = i.fields.getTextInputValue(`x${k}`);
      } catch {
        /* box left out */
      }
      this.ctx.store.explain(submission, n.item, v, i.user.username);
    });
    const after = this.ctx.store.itemNotes(submission);
    const state = this.ctx.store.reviewOf(submission) ?? 'pending';
    if (i.isFromMessage()) {
      const msg = i.message;
      const kept = withoutReviewLines(msg.content).trimEnd();
      const last = msg.content.split('\n').filter((l) => /^(✅|❌|↩️) /.test(l)).at(-1);
      await i.update({ content: [kept, explainLine(after), last].filter(Boolean).join('\n').slice(0, 2000), components: reviewButtons(submission, state, after.length), allowedMentions: { parse: [] } } as never);
    } else {
      await i.reply({ content: `Saved: ${explainLine(after)}`, flags: MessageFlags.Ephemeral });
    }
  }

  /** A list under a message: a build of `/builds`, or the finished suggestions. */
  async onSelect(i: StringSelectMenuInteraction): Promise<void> {
    if (!i.customId.startsWith(BUILD_MENU)) return this.onClear(i);
    const { data, cfg } = this.ctx;
    await i.update((buildView(data, cfg.site, i.values[0]!) ?? buildList(data, i.values[0]!)) as never);
  }

  // ------------------------------------------------------------------ data pull requests

  /** Puts approved monsters into a GitHub PR now; null when GitHub isn't set up. */
  exportNow(): (() => ReturnType<typeof exportApproved>) | null {
    const gh = this.ctx.github;
    if (!gh) return null;
    return () => exportApproved(this.ctx.store, gh, this.ctx.cfg, this.ctx.log);
  }

  /** The daily PR (called every hour; does something once a day, and only when monsters are approved). */
  async exportIfDue(now = Date.now()): Promise<void> {
    const run = this.exportNow();
    if (!run || !exportDue(this.ctx.store, this.ctx.cfg, now)) return;
    const r = await run();
    if (r.count) await this.mod(`📦 ${r.count} approved monster${r.count === 1 ? ' is' : 's are'} on the way into the simulator.`);
  }
}
