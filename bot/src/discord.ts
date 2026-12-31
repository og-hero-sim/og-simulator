/**
 * Discord glue: buttons, the chapter popups, one private thread per submission and the question-and-answer flow. The decisions live in
 * session.ts (what comes next), pipeline.ts (the reading) and ui.ts (what is shown); this file only moves events
 * between Discord and those.
 */
import {
  type Attachment,
  type AutocompleteInteraction,
  type ButtonInteraction,
  ChannelType,
  type ChatInputCommandInteraction,
  type Client,
  type Message,
  MessageFlags,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
  PermissionFlagsBits,
  type TextChannel,
  ThreadAutoArchiveDuration,
  type ThreadChannel,
} from 'discord.js';
import { keyOf, parseChapterWave, wavesIn } from './chapters';
import { BUILD_MENU, buildList, buildView, suggestBuilds } from './arena-builds';
import { BUILDS, COMMANDS, type CommandCall, SUBMIT, suggest } from './commands';
import { exportApproved, exportDue } from './exporter';
import type { GitHub } from './github';
import { creditCommand, leaderboardDetails, leaderboardReport, leaderboardView, standings, syncLeaderboard } from './leaderboard';
import { discordLeaderboard, namesOf, showLeaderboard } from './leaderboard-discord';
import { type CommandReply, changeText, explainLine, explainModal, loadTexts, type ModAction, parseExplainModal, parseModButton, parseTextModal, reviewButtons, reviewLine, runCommand, textModal, withoutReviewLines } from './mod';
import type { Deps } from './pipeline';
import { finishTicket, keepPictures, readTicket } from './pipeline';
import { type Input, type Picture, type Ticket, advance, afterReading, handle, newRun, newTicket, runPlan } from './session';
import { type SuggestionDeps, type SuggestionForum, exportSuggestions } from './suggestions-discord';
import { CLEAR, type ClearList, clearTicked, clearView, isDoneReply, newClearList, setTicks } from './suggestions-done';
import type { Ladder } from './ladder';
import { ladderCommand, suggestLadder } from './ladder-discord';
import type { Puzzles } from './puzzles-discord';
import type { VideoSubmissions } from './videos-discord';
import { type CheckMode, ID, checkChapter, closeRow, redoRow, checkChapterWave, checkModal, listingView, modNote, parseTicketButton, ticketView } from './ui';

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
  /** The placement puzzles (`/submit`, `/puzzles`). */
  puzzles?: Puzzles | null;
  /** The build ladder (`/ladder`), and whether its results reach the site. */
  ladder?: Ladder | null;
  ladderPublished?: boolean;
}

/** Sends one message of an answer to a slash command. */
type Say = (msg: CommandReply | { content: string; components?: unknown[]; files?: unknown[]; allowedMentions?: { parse: []; users: string[] } }) => Promise<unknown>;

/** Where a submission runs: a private thread (ones opened before 2026-12-24 have a channel of their own, until they're finished). */
type Room = TextChannel | ThreadChannel;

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
const VIDEO_NEEDS = FORUM_NEEDS.slice(0, 3);

/** What a player needs there to answer in their thread (a thread takes its permissions from its channel). */
const PLAYER_NEEDS: [bigint, string][] = [
  [PermissionFlagsBits.SendMessagesInThreads, 'Send Messages in Threads'],
  [PermissionFlagsBits.AttachFiles, 'Attach Files'],
  [PermissionFlagsBits.ReadMessageHistory, 'Read Message History'],
];

const lacking = (has: { has: (bit: bigint) => boolean } | null | undefined, needs: [bigint, string][]) =>
  has ? needs.filter(([bit]) => !has.has(bit)).map(([, name]) => name) : [];

const BUTTON_INPUT: Record<string, Extract<Input, { kind: 'button' }>['id']> = {
  yes: 'yes',
  no: 'no',
  done: 'done',
  skip: 'skip',
  confirm: 'confirm',
  wrong: 'wrong',
  cancel: 'cancel',
  close: 'close',
  keep: 'keep',
  quick: 'quick',
  more: 'more',
  redo: 'redo',
};

/** Pictures from Discord attachments (images only, at most 25 MB each). */
export function picturesFrom(atts: Iterable<Attachment>, from: string): Picture[] {
  const out: Picture[] = [];
  for (const a of atts) {
    const isImage = (a.contentType ?? '').startsWith('image/') || /\.(png|jpe?g)$/i.test(a.name);
    if (isImage && a.size <= 25 * 1024 * 1024) out.push({ url: a.url, name: a.name, from });
  }
  return out;
}

/** The junk box: a whole number 0-30, or null. */
export function parseJunk(text: string): number | null {
  const n = Number(text.trim().replace(/\s*junk$/i, '') || '0');
  return Number.isInteger(n) && n >= 0 && n <= 30 ? n : null;
}

export class Bot {
  /** One event at a time per ticket. */
  private queues = new Map<number, Promise<void>>();

  constructor(private ctx: BotContext) {
    loadTexts(ctx.store);
  }

  /**
   * [documented, in review]: a chapter-wave only counts as documented once its data PR is merged (it is then in the
   * simulator's data, which the bot reloads when it updates). Sent ones that aren't merged yet are "in review".
   */
  private progress(): [Set<string>, Set<string>] {
    const merged = new Set((this.ctx.data.chapter_monsters ?? []).map((m) => keyOf(m)));
    const sent = this.ctx.store.documented();
    return [merged, new Set([...sent].filter((k) => !merged.has(k)))];
  }

  // ------------------------------------------------------------------ tickets on disk

  private load(id: number): Ticket | null {
    const row = this.ctx.store.getSubmission(id);
    if (!row) return null;
    return JSON.parse(row.state_json) as Ticket;
  }

  private save(t: Ticket, threadId?: string) {
    const status = t.step.kind === 'done' ? 'done' : t.step.kind === 'cancelled' ? 'cancelled' : t.step.kind === 'confirm' ? 'confirm' : t.step.kind === 'reading' ? 'reading' : 'open';
    this.ctx.store.update(t.id, {
      state_json: JSON.stringify(t),
      ...(status === 'done' ? {} : { status }),
      gauntlet: t.gauntlet ? 1 : 0,
      junk: t.junk,
      chapter: t.cw?.chapter ?? null,
      wave: t.cw?.wave ?? null,
      ...(threadId ? { thread_id: threadId } : {}),
    });
  }

  private serial(id: number, work: () => Promise<void>): Promise<void> {
    const prev = this.queues.get(id) ?? Promise.resolve();
    const next = prev.then(work, work).catch((e) => this.error(`submission #${id}`, e));
    this.queues.set(id, next);
    return next;
  }

  // ------------------------------------------------------------------ listing

  async refreshListing(): Promise<void> {
    const ch = (await this.ctx.client.channels.fetch(this.ctx.listingChannelId)) as TextChannel | null;
    if (!ch) throw new Error('LISTING_CHANNEL_ID is not a channel the bot can see.');
    const view = listingView(this.ctx.cfg, ...this.progress());
    const key = `listing:${ch.id}`;
    const id = this.ctx.store.get(key);
    if (id) {
      try {
        const msg = await ch.messages.fetch(id);
        await msg.edit({ ...view, allowedMentions: { parse: [] } } as never);
        return;
      } catch {
        /* deleted: post a new one */
      }
    }
    const msg = await ch.send({ ...view, allowedMentions: { parse: [] } } as never);
    this.ctx.store.set(key, msg.id);
  }

  // ------------------------------------------------------------------ entry points

  async onButton(i: ButtonInteraction): Promise<void> {
    if (i.customId.startsWith('ogp:')) return this.ctx.puzzles?.onButton(i);
    if (i.customId === CLEAR.delete || i.customId === CLEAR.cancel) return this.onClear(i);
    // Both submit buttons ask for the chapter (and wave) first; pictures only once it's known to be wanted.
    if (i.customId === ID.steps || i.customId === ID.chapter) {
      if (this.tooMany(i.user.id)) return void (await i.reply({ content: this.tooManyText(), flags: MessageFlags.Ephemeral }));
      return void (await i.showModal(checkModal(i.customId === ID.steps ? 'steps' : 'chapter') as never));
    }
    if (i.customId === ID.check) return void (await i.showModal(checkModal('check') as never));
    const mb = parseModButton(i.customId);
    if (mb) return this.onModButton(i, mb);
    const b = parseTicketButton(i.customId);
    if (!b) return;
    const t = this.load(b.id);
    if (!t) return void (await i.reply({ content: 'This submission is gone.', flags: MessageFlags.Ephemeral }));
    const isMod = [PermissionFlagsBits.ManageThreads, PermissionFlagsBits.ManageChannels].some((p) => i.memberPermissions?.has(p));
    if (i.user.id !== t.userId && !isMod) return void (await i.reply({ content: 'Only the player who opened this can answer.', flags: MessageFlags.Ephemeral }));
    const id = BUTTON_INPUT[b.action];
    if (!id) return;
    await i.deferUpdate();
    await this.serial(t.id, () => this.apply(b.id, { kind: 'button', id }, i.channel as Room));
  }

  async onModal(i: ModalSubmitInteraction): Promise<void> {
    const explained = parseExplainModal(i.customId);
    if (explained) return this.onExplain(i, explained);
    const changed = parseTextModal(i.customId);
    if (changed) {
      if (this.inModChannel(i)) await i.reply({ content: changeText(changed, i.fields.getTextInputValue('text'), this.ctx.store).slice(0, 2000), allowedMentions: { parse: [] } });
      return;
    }
    const mode = /^ogb:cw:(check|steps|chapter)$/.exec(i.customId)?.[1] as CheckMode | undefined;
    if (!mode) return;
    const [merged, inReview] = this.progress();
    if (mode === 'chapter') {
      const taken = new Set([...merged, ...inReview]);
      const c = checkChapter(this.ctx.cfg, i.fields.getTextInputValue('cw'), taken);
      if (!c.ok || !c.chapter) return void (await i.reply({ content: c.text, flags: MessageFlags.Ephemeral }));
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const isTaken = (w: number) => taken.has(keyOf({ chapter: c.chapter!, wave: w }));
      const burst = this.ctx.cfg.chapters.gauntlet.burst;
      const plans = { normal: runPlan(c.chapter, c.waves, false, burst, isTaken), gauntlet: runPlan(c.chapter, c.waves, true, burst, isTaken) };
      const opened = await this.openTicket(i, 'chapter', `chapter ${c.chapter}`);
      if (!opened) return;
      const { t, room } = opened;
      await i.editReply(`${c.text} Your submission: ${room.toString()}`);
      await this.serial(t.id, () => this.run(newRun(t, c.chapter!, plans), room));
      return;
    }
    const c = checkChapterWave(this.ctx.cfg, i.fields.getTextInputValue('cw'), merged, inReview);
    if (!c.ok || mode === 'check' || !c.cw) return void (await i.reply({ content: c.text, flags: MessageFlags.Ephemeral }));
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const opened = await this.openTicket(i, 'questions', keyOf(c.cw));
    if (!opened) return;
    const { t, room } = opened;
    const next = advance({ ...t, cw: c.cw, answered: ['chapter_wave'] });
    await i.editReply(`Your submission: ${room.toString()}`);
    await this.serial(t.id, () => this.run(next, room));
  }

  async onMessage(m: Message): Promise<void> {
    // A shipped suggestion's "Done!" reply (it comes from a webhook, which counts as a bot).
    const forum = this.ctx.suggestionsForum;
    if (forum && isDoneReply(m) && forum.has(m.channel as { parentId?: string | null })) {
      await forum.markFinished(m).catch((e) => this.error('marking a finished suggestion', e));
      return this.updateLeaderboard();
    }
    if (m.author.bot) return;
    if (this.ctx.videos?.onMessage(m)) return;
    const top = this.ctx.store.byThread(m.channel.id);
    if (!top || top.user_id !== m.author.id || top.status === 'done' || top.status === 'cancelled') return;
    // A full chapter run reads its waves one by one: answers go to the wave on screen.
    const active = Number(this.ctx.store.get(`active:${top.id}`)) || 0;
    const row = active ? (this.ctx.store.getSubmission(active) ?? top) : top;
    if (row.status === 'done' || row.status === 'cancelled') return;
    const thread = m.channel as Room;
    const text = m.content.trim();
    const names = [...m.attachments.values()].map((a) => a.name);
    this.ctx.store.logTicket(row.id, 'player', [text, names.length ? `[${names.length} picture${names.length > 1 ? 's' : ''}: ${names.join(', ')}]` : ''].filter(Boolean).join(' '));
    await this.serial(row.id, async () => {
      const pictures = await keepPictures(this.ctx, row.id, picturesFrom(m.attachments.values(), ''));
      if (pictures.length) await this.apply(row.id, { kind: 'pictures', pictures }, thread);
      if (text) await this.apply(row.id, { kind: 'text', text }, thread);
    });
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
    if (call.name === 'suggestions') return exportSuggestions(this.suggestionDeps(say));
    if (call.name === 'clear-suggestions') return this.listFinished(user.id, say);
    if (call.name === 'leaderboard' || call.name === 'credit') return this.leaderboardCommand(call, say);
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

  /** The same file as `/suggestions`, for deploy/ask.sh on the server: nothing is posted. */
  async copySuggestions(say: (a: { content: string; files?: { name: string; data: Buffer }[] }) => Promise<void>): Promise<void> {
    await exportSuggestions({ ...this.suggestionDeps(async () => {}), mod: { send: (m) => say({ content: m.content.replace(/^(<@\d+> ?)+/, ''), files: m.files }) } });
  }

  /** Closes tickets nobody has answered for a day. */
  async sweepIdle(now = Date.now()): Promise<void> {
    const before = now - this.ctx.cfg.discord.idle_close_hours * 3600_000;
    for (const row of this.ctx.store.idle(before)) {
      const t = JSON.parse(row.state_json) as Ticket;
      const closed: Ticket = { ...t, step: { kind: 'cancelled', reason: 'no answer for a while. Press a button in the listing channel to start again.' } };
      this.save(closed);
      if (row.thread_id) {
        const th = (await this.ctx.client.channels.fetch(row.thread_id).catch(() => null)) as Room | null;
        if (th) await this.show(closed, th).catch(() => {});
      }
    }
  }

  /** Deletes (or locks) the threads of saved and cancelled submissions once their time is up. */
  async closeDue(now = Date.now()): Promise<void> {
    const d = this.ctx.cfg.discord;
    for (const row of this.ctx.store.closable(now - d.close_after_min * 60_000, now - d.cancel_close_sec * 1000)) {
      const th = (await this.ctx.client.channels.fetch(row.thread_id!).catch(() => null)) as Room | null;
      if (th) await this.close(th);
      this.ctx.store.update(row.id, { thread_id: null });
    }
  }

  // ------------------------------------------------------------------ flow

  private tooMany(userId: string) {
    return this.ctx.store.openFor(userId).length >= this.ctx.cfg.discord.max_open_per_player;
  }

  private tooManyText() {
    return `You already have ${this.ctx.cfg.discord.max_open_per_player} open submissions. Finish or cancel one first.`;
  }

  /**
   * A private thread for one submission, under the listing channel: only the player, the bot and moderators (Manage
   * Threads there) can see it. Null when it couldn't be opened: the player and #mod-channel have been told.
   */
  private async openTicket(i: ModalSubmitInteraction, mode: Ticket['mode'], what: string): Promise<{ t: Ticket; room: ThreadChannel } | null> {
    const id = this.ctx.store.createSubmission(i.user.id, false, null);
    const t = newTicket(id, i.user.id, mode);
    let room: ThreadChannel | null = null;
    try {
      const listing = (await this.ctx.client.channels.fetch(this.ctx.listingChannelId)) as TextChannel;
      // It outlives idle_close_hours, so Discord never archives a submission that is still open.
      room = (await listing.threads.create({
        name: threadName(id, what, i.user.username),
        type: ChannelType.PrivateThread,
        invitable: false,
        autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
      })) as ThreadChannel;
      await room.members.add(i.user.id);
    } catch (e) {
      this.save({ ...t, step: { kind: 'cancelled', reason: 'the thread could not be opened.' } });
      await room?.delete().catch(() => {});
      await i.editReply('Your submission could not be opened. A moderator has been told, please try again later.');
      await this.error(`opening a thread for submission #${id}`, e);
      return null;
    }
    this.save(t, room.id);
    const cant = lacking(i.memberPermissions, PLAYER_NEEDS);
    if (cant.length) await this.error('opening a thread', `players can't answer in it. In the listing channel, allow them: ${cant.join(', ')}`);
    return { t, room };
  }

  private async apply(id: number, input: Input, thread: Room) {
    const t = this.load(id);
    if (!t) return;
    const out = handle(t, input, parseChapterWave, (cw) => {
      const c = checkChapterWave(this.ctx.cfg, keyOf(cw), ...this.progress());
      return c.ok ? null : c.text;
    });
    if (out.reply !== null) {
      this.save(out.ticket);
      this.ctx.store.logTicket(id, 'bot', out.reply);
      const components = out.ask === 'close' ? closeRow(id) : out.ticket.pending.length && out.ticket.pending.length !== t.pending.length ? redoRow(id) : [];
      await thread.send({ content: out.reply, components, allowedMentions: { parse: [] } });
      return;
    }
    await this.run(out.ticket, thread);
  }

  /** Saves the ticket, shows its step, and does the work a step needs (reading, saving, closing). */
  private async run(t: Ticket, thread: Room): Promise<void> {
    this.save(t);
    await this.show(t, thread);
    if (t.step.kind === 'reading' && t.mode === 'chapter') return this.startWaves(t, thread);
    if (t.step.kind === 'reading') {
      let res;
      try {
        res = await readTicket(this.ctx, t);
      } catch (e) {
        await this.error(`reading submission #${t.id} (its screenshots are saved: \`/retry\` ${t.id} once it's fixed)`, e);
        return this.run({ ...t, step: { kind: 'cancelled', reason: 'something went wrong while reading. Your screenshots are saved and a moderator has been told, so you don\'t need to send them again.' } }, thread);
      }
      if (res.flags.length) await this.mod(`#${t.id} ${res.flags.map((f) => `🔎 ${f}`).join('\n')}`);
      if (res.stop) {
        return this.run({ ...t, ...(res.cw ? { cw: res.cw } : {}), step: { kind: 'cancelled', reason: res.stop } }, thread);
      }
      return this.run(afterReading(t, { cw: res.cw, missing: res.missing, reading: res.reading, built: res.built, problems: res.problems }), thread);
    }
    if (t.step.kind === 'done') {
      finishTicket(this.ctx.store, t);
      const notes = this.ctx.store.itemNotes(t.id);
      const note = [modNote(t, `<@${t.userId}>`, []), explainLine(notes)].filter(Boolean).join('\n');
      await this.mod(note, reviewButtons(t.id, 'pending', notes.length));
      await this.refreshListing().catch((e) => this.error('updating the listing', e));
    }
    // A wave of a full chapter run: on to the next one.
    if (t.parent && (t.step.kind === 'done' || t.step.kind === 'cancelled')) await this.nextWave(t.parent, thread);
    // Finished threads are deleted by closeDue (it runs every few seconds and survives restarts).
  }

  /** "Send all": one submission per batch (no thread of their own), read one after the other. */
  private async startWaves(parent: Ticket, room: Room) {
    const run = parent.run!;
    const children: number[] = [];
    for (const b of run.batches) {
      if (!b.pictures.length) continue;
      const id = this.ctx.store.createSubmission(parent.userId, parent.gauntlet === true, b.junk);
      const child: Ticket = {
        ...newTicket(id, parent.userId, 'quick'),
        gauntlet: parent.gauntlet,
        junk: b.junk,
        cw: b.wave === null ? null : { chapter: run.chapter, wave: b.wave },
        pictures: b.pictures,
        answered: ['chapter_wave', 'gauntlet', 'all', 'enemy', 'cards', 'power', 'junk'],
        step: { kind: 'reading' },
        parent: parent.id,
        waveFromScreenshot: true,
      };
      this.save(child);
      this.ctx.store.logTicket(id, 'bot', `[round ${b.wave ?? 'extra'} of chapter ${run.chapter}, run #${parent.id}]`);
      children.push(id);
    }
    this.save({ ...parent, run: { ...run, children } });
    await this.nextWave(parent.id, room);
  }

  /** Reads the next unread wave of a run; when none is left, the run is done. */
  private async nextWave(parentId: number, room: Room) {
    const parent = this.load(parentId);
    if (!parent?.run) return;
    for (const id of parent.run.children) {
      const c = this.load(id);
      if (!c || c.step.kind === 'done' || c.step.kind === 'cancelled') continue;
      this.ctx.store.set(`active:${parentId}`, String(id));
      if (c.step.kind === 'reading') await this.run(c, room);
      return; // waiting for the player on this wave
    }
    const done: Ticket = { ...parent, step: { kind: 'done' } };
    this.save(done);
    this.ctx.store.update(parentId, { status: 'done' });
    await this.show(done, room);
  }

  /**
   * `/retry`: reads a submission again from its saved screenshots, without the player (the thread may be gone).
   * Its earlier monsters (not yet in a data PR) are replaced, and the result is posted here with Approve / Reject.
   */
  async retry(n: number, who: string): Promise<string> {
    const t = this.load(n);
    if (!t) return `#${n}: no such submission.`;
    if (!t.pictures.length) return `#${n}: no screenshots were sent.`;
    if (this.ctx.store.monstersOf(n).some((m) => m.review === 'exported')) return `#${n}: already in a data PR, so it can't be read again.`;
    let answer = '';
    await this.serial(n, async () => {
      const pictures = await keepPictures(this.ctx, n, t.pictures);
      const res = await readTicket(this.ctx, { ...t, pictures, step: { kind: 'reading' } }, n);
      if (res.stop) return void (answer = `#${n}: ${res.stop}`);
      if (!res.built.length || !(res.cw ?? t.cw)) return void (answer = `#${n}: no monster could be built. ${[...res.missing, ...res.problems].join(' ')}`.trim());
      const done: Ticket = { ...t, pictures, cw: res.cw ?? t.cw, reading: res.reading, built: res.built, problems: res.problems, step: { kind: 'done' } };
      this.ctx.store.clearMonsters(n);
      this.save(done);
      finishTicket(this.ctx.store, done);
      this.ctx.store.logTicket(n, 'bot', `[read again by ${who}]`);
      const notes = this.ctx.store.itemNotes(n);
      const extra = [`read again by ${who} (the player hasn't seen this reading)`, ...res.missing.map((x) => `missing: ${x}`), ...res.problems, ...res.flags];
      await this.mod([modNote(done, `<@${t.userId}>`, extra), explainLine(notes)].filter(Boolean).join('\n'), reviewButtons(n, 'pending', notes.length));
      await this.refreshListing().catch((e) => this.error('updating the listing', e));
      answer = `#${n}: read again, posted below.`;
    });
    return answer || `#${n}: something went wrong (see the error above).`;
  }

  private async show(t: Ticket, thread: Room) {
    const key = `msg:${t.id}`;
    const last = this.ctx.store.get(key);
    if (last) {
      // Old buttons go away so only the current question can be answered.
      await thread.messages
        .fetch(last)
        .then((m) => m.edit({ components: [] }))
        .catch(() => {});
    }
    const view = ticketView(t, this.ctx.cfg);
    this.ctx.store.logTicket(t.id, 'bot', typeof (view as { content?: unknown }).content === 'string' ? (view as { content: string }).content : `[${t.step.kind}]`);
    const msg = await thread.send({ ...view, allowedMentions: { parse: [] } } as never);
    this.ctx.store.set(key, (msg as Message).id);
  }

  private async close(thread: Room) {
    try {
      if (this.ctx.cfg.discord.after_done === 'delete') await thread.delete();
      // Kept: the player can still read it but not write.
      else if ('permissionOverwrites' in thread) await thread.permissionOverwrites.edit(this.load(Number(this.ctx.store.byThread(thread.id)?.id))?.userId ?? thread.guild.id, { SendMessages: false });
      else await thread.edit({ locked: true, archived: true });
    } catch (e) {
      await this.error(`closing thread ${thread.name}`, e);
    }
  }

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
    const msg = String((e as Error)?.message ?? e).split('\n')[0]!.slice(0, 400);
    this.ctx.log(`${where}: ${(e as Error)?.stack ?? e}`);
    const key = `${where}|${msg}`;
    const last = this.recentErrors.get(key);
    if (last !== undefined && now - last < 10 * 60_000) return;
    this.recentErrors.set(key, now);
    await this.mod(`⚠️ Error while ${where}: ${msg}`);
  }

  /** What the bot still needs in the listing channel for submission threads (names as in Discord's settings). */
  private async missingPermissions(): Promise<string[]> {
    const listing = (await this.ctx.client.channels.fetch(this.ctx.listingChannelId).catch(() => null)) as TextChannel | null;
    const me = this.ctx.client.user;
    return listing && me ? lacking(listing.permissionsFor(me), BOT_NEEDS) : [];
  }

  /** The same for the suggestions forum (marking and deleting finished posts). */
  private async missingInForum(): Promise<string[]> {
    const id = this.ctx.suggestionsForum?.id;
    const forum = id ? ((await this.ctx.client.channels.fetch(id).catch(() => null)) as TextChannel | null) : null;
    const me = this.ctx.client.user;
    return forum && me ? lacking(forum.permissionsFor(me), FORUM_NEEDS) : [];
  }

  /** Says hello in #mod-channel after a start or an update, so it's easy to see that the channel works. */
  async announceStart(): Promise<void> {
    const cant = await this.missingPermissions();
    if (cant.length) await this.mod(`⚠️ Submissions won't work until I have these permissions in <#${this.ctx.listingChannelId}>: **${cant.join(', ')}**`);
    const forumCant = await this.missingInForum();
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

  // ------------------------------------------------------------------ suggestions file (/suggestions)

  /** Open `/clear-suggestions` lists, by the message showing them. A restart forgets them, and then nothing is deleted. */
  private clearLists = new Map<string, ClearList>();

  /** Marks posts whose "Done!" reply came before this feature or while the bot was off. */
  async catchUpSuggestions(): Promise<void> {
    const r = await this.ctx.suggestionsForum?.catchUp();
    if (r?.marked) await this.mod(`${this.ctx.cfg.suggestions.done_emoji} Marked ${r.marked} finished suggestion${r.marked === 1 ? '' : 's'} in the forum.`);
    for (const f of r?.failed ?? []) await this.error('marking finished suggestions', f);
  }

  /** `/clear-suggestions`: shows the finished posts; nothing is deleted before the button is pressed. */
  private async listFinished(userId: string, say: Say): Promise<void> {
    const forum = this.ctx.suggestionsForum;
    if (!forum) return void (await say({ content: "The suggestions forum isn't set up yet (SUGGESTIONS_FORUM_ID in /etc/og-bot/env)." }));
    await this.catchUpSuggestions();
    const found = await forum.finished();
    if (!found.length) return void (await say({ content: `No finished suggestions: no post has my ${this.ctx.cfg.suggestions.done_emoji}.` }));
    const list = newClearList(userId, found);
    const sent = await say(clearView(list));
    this.clearLists.set((sent as Message).id, list);
  }

  /** The menus and buttons under a `/clear-suggestions` list. */
  async onClear(i: ButtonInteraction | StringSelectMenuInteraction): Promise<void> {
    if (!this.ctx.modChannelId || i.channelId !== this.ctx.modChannelId) return;
    const list = this.clearLists.get(i.message.id);
    const forum = this.ctx.suggestionsForum;
    if (!list || !forum) return void (await i.update({ content: 'This list is out of date and nothing was deleted. Type `/clear-suggestions` again.', components: [] }));
    if (i.user.id !== list.userId) return void (await i.reply({ content: 'Only the person who typed the command can use this list.', flags: MessageFlags.Ephemeral }));
    if (i.isStringSelectMenu()) {
      setTicks(list, Number(i.customId.split(':').at(-1)), i.values);
      return void (await i.update({ ...clearView(list), allowedMentions: { parse: [] } } as never));
    }
    // Gone from here on, so a second press can't start again.
    this.clearLists.delete(i.message.id);
    if (i.customId === CLEAR.cancel) return void (await i.update({ content: 'Cancelled, nothing was deleted.', components: [] }));
    await i.update({ content: `Deleting ${list.ticked.size}…`, components: [] });
    // Remember who wrote them first: Discord forgets once they're gone.
    await this.updateLeaderboard();
    const content = await clearTicked(list, (id) => forum.remove(id));
    await i.message.edit({ content, allowedMentions: { parse: [] } });
  }

  /** A list under a message: a build of `/builds`, or the finished suggestions. */
  async onSelect(i: StringSelectMenuInteraction): Promise<void> {
    if (!i.customId.startsWith(BUILD_MENU)) return this.onClear(i);
    const { data, cfg } = this.ctx;
    await i.update((buildView(data, cfg.site, i.values[0]!) ?? buildList(data, i.values[0]!)) as never);
  }

  // ------------------------------------------------------------------ suggestion leaderboard

  private boardWork: Promise<void> = Promise.resolve();

  /** Counts again and updates the message in the leaderboard channel. One at a time; a failure goes to #mod-channel. */
  updateLeaderboard(): Promise<void> {
    this.boardWork = this.boardWork.then(() => this.countAndShow()).catch((e) => this.error('updating the suggestion leaderboard', e));
    return this.boardWork;
  }

  private boardSkips() {
    const s = this.ctx.cfg.suggestions;
    return s.leaderboard.include_owner ? [] : s.reviewer_ids;
  }

  private async countAndShow(): Promise<void> {
    const forum = this.ctx.suggestionsForum;
    if (!forum) return;
    const { store, client, cfg } = this.ctx;
    const s = cfg.suggestions;
    try {
      await syncLeaderboard(store, discordLeaderboard(client, forum, s.reviewer_ids, s.leaderboard.count_owner_thumb), s.reviewer_ids);
    } catch (e) {
      const denied = (e as { code?: number }).code === 50013;
      await this.error('checking deleted suggestions', denied ? 'I need the **View Audit Log** permission (Server Settings > Roles > my role)' : e);
    }
    const channelId = store.get('leaderboard:channel');
    if (!channelId) return;
    const list = standings(store, this.boardSkips());
    const top = list.slice(0, s.leaderboard.show);
    const names = await namesOf(client, forum.id, top.map((x) => x.userId));
    const key = `leaderboard:message:${channelId}`;
    store.set(key, await showLeaderboard(client, channelId, store.get(key), leaderboardView(list, names, s.leaderboard.show, Date.now())));
  }

  /** A post was deleted. Discord writes its audit log a moment later. */
  onThreadDelete(channel: { parentId?: string | null }): void {
    if (this.ctx.suggestionsForum?.has(channel)) setTimeout(() => void this.updateLeaderboard(), 5000);
  }

  /** `/leaderboard …` and `/credit …`. */
  private async leaderboardCommand({ name, sub, opts }: CommandCall, say: Say): Promise<void> {
    const { store, client, suggestionsForum: forum } = this.ctx;
    if (!forum) return void (await say({ content: "The suggestions forum isn't set up yet (SUGGESTIONS_FORUM_ID in /etc/og-bot/env)." }));
    if (name === 'credit') {
      const r = creditCommand(sub, opts, store);
      await say({ content: r.text });
      if (r.changed) await this.updateLeaderboard();
      return;
    }
    if (sub === 'channel') store.set('leaderboard:channel', opts.channel!);
    await this.updateLeaderboard();
    const ids = [...new Set([...store.suggestions().flatMap((p) => (p.approved && p.author_id ? [p.author_id] : [])), ...store.suggestionExtras().map((e) => e.user_id)])];
    const names = await namesOf(client, forum.id, ids);
    const parts = sub === 'all' ? leaderboardDetails(store, this.boardSkips(), names) : leaderboardReport(store, this.boardSkips(), names, store.get('leaderboard:channel'));
    for (const content of parts) await say({ content });
  }

  private suggestionDeps(say: Say): SuggestionDeps {
    return {
      cfg: this.ctx.cfg.suggestions,
      forum: this.ctx.suggestionsForum ?? null,
      mod: { send: (msg) => say({ content: msg.content, files: (msg.files ?? []).map((f) => ({ attachment: f.data, name: f.name })), allowedMentions: { parse: [], users: msg.ping ?? [] } }) },
      botId: this.ctx.client.user?.id ?? '',
      fetchBytes: this.ctx.fetchBytes,
    };
  }

  /** Puts approved monsters into a GitHub PR now; null when GitHub isn't set up. */
  exportNow(): (() => ReturnType<typeof exportApproved>) | null {
    const gh = this.ctx.github;
    if (!gh) return null;
    return () => exportApproved(this.ctx.store, gh, this.ctx.cfg);
  }

  /** The daily PR (called every hour; does something once a day, and only when monsters are approved). */
  async exportIfDue(now = Date.now()): Promise<void> {
    const run = this.exportNow();
    if (!run || !exportDue(this.ctx.store, this.ctx.cfg, now)) return;
    const r = await run();
    if (r.count) await this.mod(`📦 ${r.addedTo ? 'Added' : 'Opened'} ${r.count} approved monster${r.count === 1 ? '' : 's'} in a data PR: <${r.url}>`);
  }
}

/** "Monster #12 · 66-1 · player" (Discord allows 100 characters). */
export function threadName(id: number, what: string, username: string): string {
  return `Monster #${id} · ${what} · ${username}`.slice(0, 100);
}
