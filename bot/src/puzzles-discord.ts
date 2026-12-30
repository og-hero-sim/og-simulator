/**
 * Placement puzzles on Discord: `/submit`, the officials' review, the daily puzzle, the leaderboard, and `/puzzles setup`,
 * which makes the channels and roles. It only ever adds: nothing on the server is changed or deleted.
 */
import { type ButtonInteraction, ChannelType, type ChatInputCommandInteraction, type Client, type Guild, MessageFlags, PermissionFlagsBits as P, type TextChannel } from 'discord.js';
import { dailySeed, dayOf } from '../../src/engine/placement/code';
import type { BotConfig } from './config';
import { rankedLines } from './leaderboard';
import { showLeaderboard } from './leaderboard-discord';
import type { JobResult } from './puzzle-job';
import type { RunPuzzle } from './puzzle-runner';
import { CHANNELS, ID, type Part, type PuzzleChannel, WHY, boardView, dailyPost, dayBoard, monthBoard, parseReview, partKey, puzzleUrl, resultLine, reviewRow, reviewView, setupButtons, setupList, underDay } from './puzzles';
import type { Store } from './store';

export interface PuzzleDeps {
  cfg: BotConfig['puzzles'];
  site: string;
  client: Client;
  store: Store;
  run: RunPuzzle;
  /** Tells #mod-channel. */
  problem: (where: string, e: unknown) => Promise<void>;
  now?: () => number;
  /** A secret number, new for every puzzle: which fights decide. */
  secret?: () => number;
}

type SetupReply = { content: string; components?: unknown[] };

const NEEDS: [bigint, string][] = [
  [P.ManageChannels, 'Manage Channels'],
  [P.ManageRoles, 'Manage Roles'],
];
/** What I need in the new channels. A bot can only hand out permissions it has itself. */
const MINE = [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory];

/** A code's puzzle: its seed and check. */
function puzzleOf(code: string): string | null {
  const m = /ogp1\.([a-z0-9-]{1,40})\.([a-z0-9]{1,8})\./i.exec(code);
  return m && `${m[1]}.${m[2]}`.toLowerCase();
}

export class Puzzles {
  /** Players whose entry is being scored. */
  private busy = new Set<string>();
  private posting = false;
  /** Optimize's search for the day's puzzle, while it runs. */
  private warming: Promise<void> = Promise.resolve();

  constructor(private d: PuzzleDeps) {}

  private now = () => this.d.now?.() ?? Date.now();
  private today = () => new Date(this.now()).toISOString().slice(0, 10);
  private idOf = (part: Part) => this.d.store.get(partKey(part)) || null;
  /** True once `/puzzles setup` has run. */
  ready = () => CHANNELS.every((c) => this.idOf(c));

  private async channel(which: PuzzleChannel): Promise<TextChannel | null> {
    const id = this.idOf(which);
    return id ? ((await this.d.client.channels.fetch(id)) as TextChannel | null) : null;
  }

  /** The same fights for everyone who sends in this puzzle. */
  private seedBase(seed: string): number {
    const key = `puzzle:fights:${seed}`;
    const known = this.d.store.get(key);
    if (known) return Number(known);
    const n = this.d.secret?.() ?? 1e6 + Math.floor(Math.random() * 1e9);
    this.d.store.set(key, String(n));
    return n;
  }

  // ------------------------------------------------------------------ /submit

  async onSubmit(i: ChatInputCommandInteraction): Promise<void> {
    const hidden = { flags: MessageFlags.Ephemeral } as const;
    if (!this.ready()) return void (await i.reply({ content: "Placement puzzles aren't set up on this server yet.", ...hidden }));
    const user = i.user.id;
    if (this.busy.has(user)) return void (await i.reply({ content: 'Your last entry is still being scored. Try again in a moment.', ...hidden }));
    this.busy.add(user);
    try {
      // Only the player sees the answer: the code would give the arrangement away.
      await i.deferReply(hidden);
      const content = await this.submit(user, this.isTrainer(i), i.options.getString('code', true), i.options.getString('wrong')?.trim() || null);
      await i.editReply({ content, allowedMentions: { parse: [] } });
    } catch (e) {
      await this.d.problem('scoring a puzzle entry', e);
      await i.editReply({ content: 'Something went wrong while scoring. A moderator has been told, please try again later.' }).catch(() => {});
    } finally {
      this.busy.delete(user);
    }
  }

  private isTrainer(i: ChatInputCommandInteraction): boolean {
    const role = this.idOf('trainer');
    const roles = i.member?.roles;
    return !!role && !!roles && (Array.isArray(roles) ? roles.includes(role) : roles.cache.has(role));
  }

  private async submit(user: string, trainer: boolean, code: string, note: string | null): Promise<string> {
    const { store, cfg, site } = this.d;
    const at = this.today();
    const puzzle = puzzleOf(code);
    if (!puzzle) return WHY.unreadable;
    const key = `puzzle:optimized:${puzzle}`;
    // Its search is running already: don't start a second one.
    if (puzzle.startsWith(`${dailySeed(at)}.`)) await this.warming;
    const r: JobResult = await this.d.run({ code, seedBase: this.seedBase(puzzle), fights: cfg.fights, optimized: store.get(key) });
    if (!r.ok) return WHY[r.why];
    store.set(key, r.optimized!);
    const score = r.score!;
    // An old daily puzzle still gets a score, but only its own day counts.
    const day = dayOf(r.puzzle.seed) === at ? at : null;
    const before = day ? dayBoard(store, day).find((x) => x.userId === user) : undefined;
    const others = store.puzzleEntriesOf(r.code!);
    const review = trainer && (score >= cfg.review_from || !!note) && !others.some((e) => e.review !== 'none');
    const id = store.addPuzzleEntry({ user_id: user, seed: r.puzzle.seed, day, code: r.code!, goal: r.puzzle.goal, score, note, review: review ? 'pending' : 'none' });
    const lines = [`You scored **${score}**. Optimize's own arrangement is 100.`];
    if (day) {
      const board = dayBoard(store, day);
      const better = !before || score > before.value;
      const place = board.findIndex((x) => x.value === board.find((b) => b.userId === user)!.value) + 1;
      lines.push(better ? `That's your best today, and number ${place} so far.` : `Your best today stays ${before.value}.`);
      if (better) await this.quietly('posting a puzzle result', () => this.postResult(day, resultLine(user, score, place)));
      await this.quietly('updating the puzzle leaderboard', () => this.updateBoard());
    } else lines.push(dayOf(r.puzzle.seed) ? "That daily puzzle's day is over, so it doesn't count on the leaderboard." : "Only today's puzzle counts on the leaderboard.");
    if (review) {
      const e = store.puzzleEntry(id)!;
      await this.quietly('sending a puzzle entry to the officials', async () => void (await (await this.channel('review'))?.send({ ...reviewView(e, r.puzzle, site), allowedMentions: { parse: [] } } as never)));
      lines.push('The officials will look at it. If they approve it, Optimize learns from it.');
    } else if (note && !trainer) lines.push('Only players with the trainer role can report a wrong score here. Please post it in the suggestions forum.');
    return lines.join('\n');
  }

  /** A line in the results channel, under a heading for its day. */
  private async postResult(day: string, line: string): Promise<void> {
    const key = 'puzzle:results-day';
    const under = this.d.store.get(key) ?? '';
    const content = underDay(line, day, under);
    if (day > under) this.d.store.set(key, day);
    await (await this.channel('results'))?.send({ content, allowedMentions: { parse: [] } });
  }

  /** A failed post must not cost the player their score. */
  private async quietly(where: string, work: () => Promise<void>) {
    await work().catch((e) => this.d.problem(where, e));
  }

  // ------------------------------------------------------------------ buttons

  async onButton(i: ButtonInteraction): Promise<void> {
    const review = parseReview(i.customId);
    if (review) return this.onReview(i, review);
    const [, action, user, officials] = i.customId.split(':');
    if (i.user.id !== user) return void (await i.reply({ content: 'Only the person who typed the command can answer.', flags: MessageFlags.Ephemeral }));
    if (`ogp:${action}` !== ID.create) return void (await i.update({ content: 'Cancelled, nothing was made.', components: [] }));
    await i.update({ content: 'Making the channels and roles…', components: [] });
    await i.message.edit({ content: await this.create(i.guild!, officials === 'new' ? null : officials!), allowedMentions: { parse: [] } });
    await this.tick();
  }

  private async onReview(i: ButtonInteraction, { state, id }: NonNullable<ReturnType<typeof parseReview>>) {
    // Whoever can see the review channel is an official.
    if (i.channelId !== this.idOf('review')) return;
    const e = this.d.store.puzzleEntry(id);
    if (!e) return void (await i.reply({ content: 'This entry is gone.', flags: MessageFlags.Ephemeral }));
    this.d.store.reviewPuzzle(id, state, state === 'pending' ? null : i.user.id);
    const base = i.message.content.split('\n').filter((l) => !/^(✅|❌) /.test(l));
    if (state !== 'pending') base.push(state === 'approved' ? `✅ Approved by <@${i.user.id}>` : `❌ Rejected by <@${i.user.id}>`);
    await i.update({ content: base.join('\n').slice(0, 2000), components: reviewRow(id, state, puzzleUrl(this.d.site, e.code)), allowedMentions: { parse: [] } } as never);
  }

  // ------------------------------------------------------------------ /puzzles setup

  /** What isn't there yet (never made, or deleted since). */
  private async missing(guild: Guild): Promise<Set<Part>> {
    const roles = await guild.roles.fetch();
    const channels = await guild.channels.fetch();
    const all: Part[] = ['trainer', 'official', 'category', ...CHANNELS];
    return new Set(all.filter((part) => {
      const id = this.idOf(part);
      return !id || !(part === 'trainer' || part === 'official' ? roles : channels).has(id);
    }));
  }

  private async lacking(guild: Guild): Promise<string[]> {
    const me = await guild.members.fetchMe({ force: true });
    return NEEDS.filter(([bit]) => !me.permissions.has(bit)).map(([, name]) => name);
  }

  private rename = () => this.d.client.user!.username !== this.d.cfg.bot_name;

  /** The list to read before anything happens. */
  async setup(guild: Guild, userId: string, officials: string | null): Promise<SetupReply> {
    const missing = await this.missing(guild);
    // A role picked now only matters while the review channel still has to be made.
    const role = missing.has('review') ? officials : null;
    const list = setupList(this.d.cfg, missing, role, this.rename());
    if (!list.length) return { content: `Everything is there already: <#${this.idOf('daily')}>, <#${this.idOf('results')}>, <#${this.idOf('leaderboard')}>, <#${this.idOf('review')}>.` };
    const lacks = await this.lacking(guild);
    const intro = ['**This is what I will make.** I only add these. Nothing on the server is changed or deleted.', ...list];
    if (lacks.length) return { content: [...intro, '', `First give me: **${lacks.join(', ')}** (Server Settings > Roles > my role). Then type \`/puzzles setup\` again.`].join('\n') };
    return { content: intro.join('\n'), components: setupButtons(userId, role) };
  }

  /** Makes what's missing. Each id is saved at once, so a second try goes on where the first stopped. */
  private async create(guild: Guild, officials: string | null): Promise<string> {
    const { cfg, store, client } = this.d;
    const missing = await this.missing(guild);
    const made = (part: Part, id: string) => store.set(partKey(part), id);
    const me = client.user!.id;
    const everyone = guild.roles.everyone.id;
    const reason = 'Placement puzzles (/puzzles setup)';
    try {
      if (missing.has('trainer')) made('trainer', (await guild.roles.create({ name: cfg.trainer_role, permissions: [], reason })).id);
      if (officials) made('official', officials);
      else if (missing.has('official')) made('official', (await guild.roles.create({ name: cfg.official_role, permissions: [], reason })).id);
      if (missing.has('category')) made('category', (await guild.channels.create({ name: cfg.category, type: ChannelType.GuildCategory, reason })).id);
      for (const c of CHANNELS) {
        if (!missing.has(c)) continue;
        const mine = { id: me, allow: MINE };
        const permissionOverwrites =
          c === 'review' ? [{ id: everyone, deny: [P.ViewChannel] }, { id: this.idOf('official')!, allow: [P.ViewChannel] }, mine] : c === 'results' ? [mine] : [{ id: everyone, deny: [P.SendMessages] }, mine];
        made(c, (await guild.channels.create({ name: cfg.channels[c].name, topic: cfg.channels[c].topic, type: ChannelType.GuildText, parent: this.idOf('category')!, permissionOverwrites, reason })).id);
      }
    } catch (e) {
      await this.d.problem('making the puzzle channels', e);
      return 'Discord refused one of them (see the error here). What was made stays. Fix the permission and type `/puzzles setup` again: I go on from there.';
    }
    const lines = [
      `Done: <#${this.idOf('daily')}>, <#${this.idOf('results')}>, <#${this.idOf('leaderboard')}>, <#${this.idOf('review')}>.`,
      `Give <@&${this.idOf('trainer')}> to players whose entries may train Optimize, and <@&${this.idOf('official')}> to whoever approves them.`,
    ];
    if (this.rename()) await client.user!.setUsername(cfg.bot_name).catch(async (e) => (await this.d.problem('changing my name', e), lines.push(`Discord didn't let me change my name. You can do it in the Developer Portal: **${cfg.bot_name}**.`)));
    return lines.join('\n');
  }

  /** `/puzzles entries`. */
  entries(): { content: string; files?: { attachment: Buffer; name: string }[] } {
    const codes = this.d.store.approvedPuzzles();
    if (!codes.length) return { content: 'No entry has been approved yet.' };
    return { content: `${codes.length} approved arrangement${codes.length === 1 ? '' : 's'}. Send this file to the Claude project to train Optimize with it.`, files: [{ attachment: Buffer.from(`${codes.join('\n')}\n`), name: 'entries.txt' }] };
  }

  // ------------------------------------------------------------------ daily puzzle and leaderboard

  private async names(ids: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const guild = (await this.channel('leaderboard'))?.guild;
    for (const id of new Set(ids)) {
      const name = await guild?.members.fetch(id).then((m) => m.displayName).catch(() => null);
      if (name) out.set(id, name);
    }
    return out;
  }

  async updateBoard(): Promise<void> {
    const { store, client, cfg } = this.d;
    const id = this.idOf('leaderboard');
    if (!id) return;
    const day = this.today();
    const names = await this.names([...dayBoard(store, day).slice(0, cfg.show), ...monthBoard(store, day).slice(0, cfg.show)].map((x) => x.userId));
    const key = `puzzle:board:${id}`;
    store.set(key, await showLeaderboard(client, id, store.get(key), boardView(store, day, names, cfg.show, this.now())));
  }

  /** Called every minute: posts the day's puzzle once. */
  async tick(): Promise<void> {
    const { store, cfg, site } = this.d;
    const day = this.today();
    if (this.posting || !this.ready() || store.get('puzzle:posted') === day) return;
    this.posting = true;
    try {
      const r = await this.d.run({ seed: dailySeed(day), seedBase: 0, fights: 0 });
      if (!r.ok) throw new Error(`today's puzzle could not be made (${r.why})`);
      const yesterday = new Date(this.now() - 86_400_000).toISOString().slice(0, 10);
      const best = dayBoard(store, yesterday);
      const winners = rankedLines(best, await this.names(best.slice(0, 3).map((x) => x.userId)), 3);
      await (await this.channel('daily'))!.send({ ...dailyPost(site, day, r.puzzle, winners), allowedMentions: { parse: [] } } as never);
      store.set('puzzle:posted', day);
      await this.updateBoard();
      // The slow part of scoring, done before the first entry comes in. Entries wait their turn meanwhile.
      this.warming = this.quietly("working out Optimize's arrangement of the daily puzzle", async () => {
        const o = await this.d.run({ seed: dailySeed(day), seedBase: 0, fights: 0, search: true });
        const of = o.ok && o.optimized ? puzzleOf(o.optimized) : null;
        if (o.ok && of) store.set(`puzzle:optimized:${of}`, o.optimized!);
      });
      await this.warming;
    } catch (e) {
      if ((e as { code?: number }).code === 10003) {
        // Somebody deleted a puzzle channel: that switches the puzzles off until setup runs again.
        for (const c of CHANNELS) if (!(await this.channel(c).catch(() => null))) store.set(partKey(c), '');
        await this.d.problem('posting the daily puzzle', 'a puzzle channel was deleted, so the puzzles are off. `/puzzles setup` makes it again');
      } else await this.d.problem('posting the daily puzzle', e);
    } finally {
      this.posting = false;
    }
  }
}
