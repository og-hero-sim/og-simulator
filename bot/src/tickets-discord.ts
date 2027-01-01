/**
 * Chapter monster submissions on Discord: the submit buttons and their popups, one private thread per submission and the
 * question-and-answer flow. What comes next is decided in session.ts, the reading in pipeline.ts, what is shown in ui.ts.
 */
import {
  type Attachment,
  type ButtonInteraction,
  ChannelType,
  type Message,
  MessageFlags,
  type ModalSubmitInteraction,
  PermissionFlagsBits,
  type TextChannel,
  ThreadAutoArchiveDuration,
  type ThreadChannel,
} from 'discord.js';
import type { BotContext, Reporter, Room } from './bot-context';
import { keyOf, parseChapterWave } from './chapters';
import { PLAYER_NEEDS, lacking } from './discord-permissions';
import { explainLine, reviewButtons } from './mod';
import { finishTicket, keepPictures, readTicket } from './pipeline';
import { type Input, type Picture, type Ticket, advance, afterReading, handle, newRun, newTicket, runPlan } from './session';
import { type CheckMode, ID, checkChapter, checkChapterWave, checkModal, closeRow, listingView, modNote, parseTicketButton, redoRow, ticketView } from './ui';
import { errorText } from './words';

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

export class Tickets {
  /** One event at a time per ticket. */
  private queues = new Map<number, Promise<void>>();

  constructor(private ctx: BotContext, private tell: Reporter) {}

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
    const next = prev.then(work, work).catch((e) => this.tell.error(`submission #${id}`, e));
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
      } catch (e) {
        if ((e as { code?: number }).code !== 10008) throw e; // Unknown Message: deleted, so post a new one
      }
    }
    const msg = await ch.send({ ...view, allowedMentions: { parse: [] } } as never);
    this.ctx.store.set(key, msg.id);
  }

  // ------------------------------------------------------------------ entry points

  /** The submit buttons, and the buttons in a submission's thread. */
  async onButton(i: ButtonInteraction): Promise<void> {
    // Both submit buttons ask for the chapter (and wave) first; pictures only once it's known to be wanted.
    if (i.customId === ID.steps || i.customId === ID.chapter) {
      if (this.tooMany(i.user.id)) return void (await i.reply({ content: this.tooManyText(), flags: MessageFlags.Ephemeral }));
      return void (await i.showModal(checkModal(i.customId === ID.steps ? 'steps' : 'chapter') as never));
    }
    if (i.customId === ID.check) return void (await i.showModal(checkModal('check') as never));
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

  /** The popup that asks for the chapter (and wave). */
  async onModal(i: ModalSubmitInteraction): Promise<void> {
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
      const plans = { normal: runPlan(c.waves, false, burst, isTaken), gauntlet: runPlan(c.waves, true, burst, isTaken) };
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

  /** What a player writes in their thread. */
  async onMessage(m: Message): Promise<void> {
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

  /** Threads that couldn't be looked up or closed, by submission: not asked for again before this time. */
  private closeAgain = new Map<number, number>();
  /** Threads #mod-channel was told about: after that, only the server log is. */
  private closeTold = new Set<string>();

  /** Deletes (or locks) the threads of saved and cancelled submissions once their time is up. */
  async closeDue(now = Date.now()): Promise<void> {
    const d = this.ctx.cfg.discord;
    for (const row of this.ctx.store.closable(now - d.close_after_min * 60_000, now - d.cancel_close_sec * 1000)) {
      if ((this.closeAgain.get(row.id) ?? 0) > now) continue;
      try {
        const th = (await this.ctx.client.channels.fetch(row.thread_id!)) as Room | null;
        if (!th) throw new Error("Discord doesn't say which server it is in");
        if (!(await this.close(th))) {
          this.closeAgain.set(row.id, now + 10 * 60_000);
          continue;
        }
      } catch (e) {
        // Unknown Channel: somebody deleted it already. After anything else the thread is still there.
        if ((e as { code?: number }).code !== 10003) {
          this.closeAgain.set(row.id, now + 10 * 60_000);
          this.ctx.log(`Can't look up the thread of submission #${row.id} to close it, trying again in 10 minutes: ${errorText(e)}`);
          continue;
        }
      }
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
      await this.tell.error(`opening a thread for submission #${id}`, e);
      return null;
    }
    this.save(t, room.id);
    const cant = lacking(i.memberPermissions, PLAYER_NEEDS);
    if (cant.length) await this.tell.error('opening a thread', `players can't answer in it. In the listing channel, allow them: ${cant.join(', ')}`);
    return { t, room };
  }

  /** Reads the ticket's pictures; what goes wrong on the bot's side is reported. */
  private read(t: Ticket, rereadOf?: number) {
    return readTicket({ ...this.ctx, problem: (where, e) => this.tell.error(where, e) }, t, rereadOf);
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
        res = await this.read(t);
      } catch (e) {
        await this.tell.error(`reading submission #${t.id} (its screenshots are saved: \`/retry\` ${t.id} once it's fixed)`, e);
        return this.run({ ...t, step: { kind: 'cancelled', reason: 'something went wrong while reading. Your screenshots are saved and a moderator has been told, so you don\'t need to send them again.' } }, thread);
      }
      if (res.flags.length) await this.tell.mod(`#${t.id} ${res.flags.map((f) => `🔎 ${f}`).join('\n')}`);
      if (res.stop) {
        return this.run({ ...t, ...(res.cw ? { cw: res.cw } : {}), step: { kind: 'cancelled', reason: res.stop } }, thread);
      }
      return this.run(afterReading(t, { cw: res.cw, missing: res.missing, reading: res.reading, built: res.built, problems: res.problems, failed: res.failed }), thread);
    }
    if (t.step.kind === 'done') {
      finishTicket(this.ctx.store, t);
      const notes = this.ctx.store.itemNotes(t.id);
      const note = [modNote(t, `<@${t.userId}>`, []), explainLine(notes)].filter(Boolean).join('\n');
      await this.tell.mod(note, reviewButtons(t.id, 'pending', notes.length));
      await this.refreshListing().catch((e) => this.tell.error('updating the listing', e));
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
      const res = await this.read({ ...t, pictures, step: { kind: 'reading' } }, n);
      if (res.stop) return void (answer = `#${n}: ${res.stop}`);
      if (!res.built.length || !(res.cw ?? t.cw)) return void (answer = `#${n}: no monster could be built. ${[...res.missing, ...res.problems].join(' ')}`.trim());
      const done: Ticket = { ...t, pictures, cw: res.cw ?? t.cw, reading: res.reading, built: res.built, problems: res.problems, step: { kind: 'done' } };
      this.ctx.store.clearMonsters(n);
      this.save(done);
      finishTicket(this.ctx.store, done);
      this.ctx.store.logTicket(n, 'bot', `[read again by ${who}]`);
      const notes = this.ctx.store.itemNotes(n);
      const extra = [`read again by ${who} (the player hasn't seen this reading)`, ...res.missing.map((x) => `missing: ${x}`), ...res.problems, ...res.flags];
      await this.tell.mod([modNote(done, `<@${t.userId}>`, extra), explainLine(notes)].filter(Boolean).join('\n'), reviewButtons(n, 'pending', notes.length));
      await this.refreshListing().catch((e) => this.tell.error('updating the listing', e));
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

  /** False: it's still there, and closeDue tries again. */
  private async close(thread: Room): Promise<boolean> {
    try {
      if (this.ctx.cfg.discord.after_done === 'delete') await thread.delete();
      // Kept: the player can still read it but not write.
      else if ('permissionOverwrites' in thread) await thread.permissionOverwrites.edit(this.load(Number(this.ctx.store.byThread(thread.id)?.id))?.userId ?? thread.guild.id, { SendMessages: false });
      else await thread.edit({ locked: true, archived: true });
      return true;
    } catch (e) {
      // Unknown Channel: somebody deleted it already, which discord.js's memory of channels didn't know.
      if ((e as { code?: number }).code === 10003) return true;
      if (this.closeTold.has(thread.id)) this.ctx.log(`closing thread ${thread.name}: ${errorText(e)}`);
      else await this.tell.error(`closing thread ${thread.name}`, e);
      this.closeTold.add(thread.id);
      return false;
    }
  }

}

/** "Monster #12 · 66-1 · player" (Discord allows 100 characters). */
function threadName(id: number, what: string, username: string): string {
  return `Monster #${id} · ${what} · ${username}`.slice(0, 100);
}
