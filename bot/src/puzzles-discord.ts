/**
 * Placement and arena puzzles on Discord: `/submit`, the officials' review, the daily puzzle, the leaderboard, and `/puzzles setup`,
 * which makes the channels and roles. It only adds, and renames a channel of its own whose name changed: nothing is deleted.
 */
import { type ButtonInteraction, ChannelType, type ChatInputCommandInteraction, type Client, type Guild, MessageFlags, PermissionFlagsBits as P, type TextChannel } from 'discord.js';
import { RANDOM } from '../../src/engine/arena/league';
import { arenaSeedParts } from '../../src/engine/arena/puzzle';
import { dailySeed, dayOf } from '../../src/engine/placement/code';
import { joinTopBuilds } from './arena-join';
import type { BotConfig } from './config';
import type { GitHub } from './github';
import { rankedLines } from './leaderboard';
import { showLeaderboard } from './leaderboard-discord';
import type { ArenaFacts, JobResult } from './puzzle-job';
import type { RunPuzzle } from './puzzle-runner';
import { CHANNELS, ID, NEEDED, type Part, type PuzzleChannel, WHY, arenaBoardView, arenaDayBoard, arenaMonthBoard, arenaPost, arenaResultLine, arenaScoreLine, boardView, dailyPost, dayBoard, monthBoard, parseReview, partKey, puzzleUrl, resultLine, reviewCode, reviewRow, reviewView, setupButtons, setupList, underDay } from './puzzles';
import type { Store } from './store';

export interface PuzzleDeps {
  cfg: BotConfig['puzzles'];
  site: string;
  client: Client;
  store: Store;
  run: RunPuzzle;
  /** Tells #mod-channel. */
  problem: (where: string, e: unknown) => Promise<void>;
  /** For the pull request with players' builds; null = no token, so none are added. */
  github?: { gh: GitHub; base: string } | null;
  tell?: (text: string) => Promise<unknown>;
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
  ready = () => NEEDED.every((c) => this.idOf(c));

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
    if (!this.ready()) return void (await i.reply({ content: "Puzzles aren't set up on this server yet.", ...hidden }));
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
    if (/oga1\./i.test(code)) return this.submitArena(user, trainer, code, note);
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

  /** An arena build: scored against its league. A build somebody else found first that day, or one the league has, doesn't count. */
  private async submitArena(user: string, trainer: boolean, code: string, note: string | null): Promise<string> {
    const { store, cfg, site } = this.d;
    const at = this.today();
    const typed = /oga1\.([a-z0-9-]{1,40})\.([a-z0-9]{1,8})\./i.exec(code);
    const seed = typed?.[1]!.toLowerCase();
    const parts = seed ? arenaSeedParts(seed) : null;
    if (!parts) return WHY.unreadable;
    const seen = parts.day === at ? store.arenaSeen(seed!, at, user) : [];
    const r = await this.d.run({ code, seedBase: this.seedBase(`${seed}.${typed![2]!.toLowerCase()}`), fights: 0, fightsPct: cfg.arena.fights_pct, seen: seen.map((s) => s.code) });
    if (!r.ok) return r.why === 'does_not_fit' ? 'That build breaks a rule of its league (Mythic gear, links, pet points or the bag). Copy the code from the Puzzle page again.' : WHY[r.why];
    const a = r.arena!;
    const score = r.score!;
    const known = a.same && ('league' in a.same ? `That build is in the league already (**${a.same.league}**)` : cfg.arena.first_finder_only ? `<@${seen[a.same.seen]!.user_id}> sent in nearly the same build first today` : null);
    const day = parts.day === at && !known ? at : null;
    const before = day ? arenaDayBoard(store, day, a.league).find((x) => x.userId === user) : undefined;
    const review = trainer && !(a.same && 'league' in a.same) && (score >= cfg.arena.review_from || !!note) && !store.puzzleEntriesOf(r.code!).some((e) => e.review !== 'none');
    const id = store.addPuzzleEntry({ user_id: user, seed: r.puzzle.seed, day, code: r.code!, goal: 'arena', score, note, review: review ? 'pending' : 'none', league: a.league });
    const lines = [arenaScoreLine(score, a)];
    if (known) lines.push(`${known}, so it doesn't count. Change it into something of your own.`);
    else if (day) {
      const board = arenaDayBoard(store, day, a.league);
      const better = !before || score > before.value;
      const place = board.findIndex((x) => x.value === board.find((b) => b.userId === user)!.value) + 1;
      lines.push(better ? `That's your best in ${a.leagueName} today, and number ${place} so far.` : `Your best in ${a.leagueName} today stays ${before.value}.`);
      if (better) await this.quietly('posting an arena result', () => this.postResult(day, arenaResultLine(user, score, a, place)));
      await this.quietly('updating the arena leaderboard', () => this.updateArenaBoard());
    } else lines.push(parts.day ? "That puzzle's day is over, so it doesn't count on the leaderboard." : "Only today's puzzles count on the leaderboard.");
    if (review) {
      const e = store.puzzleEntry(id)!;
      await this.quietly('sending an arena entry to the officials', async () => void (await (await this.channel('review'))?.send({ ...reviewView(e, r.puzzle, site), allowedMentions: { parse: [] } } as never)));
      lines.push('The officials will look at it. If they approve it, it joins the league.');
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
    await i.update({ content: base.join('\n').slice(0, 2000), components: reviewRow(id, state, puzzleUrl(this.d.site, reviewCode(e))), allowedMentions: { parse: [] } } as never);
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

  /** Channels that still have the name they were made with before it changed. One the owner renamed stays as it is. */
  private async oldNames(guild: Guild): Promise<PuzzleChannel[]> {
    const channels = await guild.channels.fetch();
    return CHANNELS.filter((c) => this.d.cfg.channels[c].was && channels.get(this.idOf(c) ?? '')?.name === this.d.cfg.channels[c].was);
  }

  private rename = () => this.d.client.user!.username !== this.d.cfg.bot_name;

  /** The list to read before anything happens. */
  async setup(guild: Guild, userId: string, officials: string | null): Promise<SetupReply> {
    const missing = await this.missing(guild);
    // A role picked now only matters while the review channel still has to be made.
    const role = missing.has('review') ? officials : null;
    const list = setupList(this.d.cfg, missing, role, this.rename(), await this.oldNames(guild));
    if (!list.length) return { content: `Everything is there already: <#${this.idOf('daily')}>, <#${this.idOf('arena')}>, <#${this.idOf('results')}>, <#${this.idOf('leaderboard')}>, <#${this.idOf('review')}>.` };
    const lacks = await this.lacking(guild);
    const intro = ['**This is what I will do.** Nothing else on the server is changed, and nothing is deleted.', ...list];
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
      for (const c of await this.oldNames(guild)) await guild.channels.edit(this.idOf(c)!, { name: cfg.channels[c].name, topic: cfg.channels[c].topic, reason });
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
      `Done: <#${this.idOf('daily')}>, <#${this.idOf('arena')}>, <#${this.idOf('results')}>, <#${this.idOf('leaderboard')}>, <#${this.idOf('review')}>.`,
      `Give <@&${this.idOf('trainer')}> to players whose entries may train Optimize, and <@&${this.idOf('official')}> to whoever approves them.`,
    ];
    if (this.rename()) await client.user!.setUsername(cfg.bot_name).catch(async (e) => (await this.d.problem('changing my name', e), lines.push(`Discord didn't let me change my name. You can do it in the Developer Portal: **${cfg.bot_name}**.`)));
    return lines.join('\n');
  }

  /** `/puzzles entries`. */
  async entries(): Promise<{ content: string; files?: { attachment: Buffer; name: string }[] }> {
    const codes = this.d.store.approvedPuzzles();
    const builds = this.d.store.approvedArena();
    if (!codes.length && !builds.length) return { content: 'No entry has been approved yet.' };
    const file = (name: string, lines: string[]) => (lines.length ? [{ attachment: Buffer.from(`${lines.join('\n')}\n`), name }] : []);
    const names = await this.names(builds.map((b) => b.user_id));
    const count = [...(codes.length ? [`${codes.length} approved arrangement${codes.length === 1 ? '' : 's'}`] : []), ...(builds.length ? [`${builds.length} approved arena build${builds.length === 1 ? '' : 's'}`] : [])].join(' and ');
    return {
      content: `${count}. Send this to the Claude project: arrangements train Optimize, arena builds join their league.`,
      files: [...file('entries.txt', codes), ...file('arena-entries.txt', builds.map((b) => `${b.code} ${(names.get(b.user_id) ?? '').replace(/\s+/g, ' ')}`.trim()))],
    };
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

  /** The day's arena puzzles, worked out once a day. */
  private async leagues(day: string): Promise<ArenaFacts[]> {
    const saved = this.d.store.get('puzzle:arena-day');
    const known = saved ? (JSON.parse(saved) as { day: string; leagues: ArenaFacts[] }) : null;
    if (known?.day === day) return known.leagues;
    const r = await this.d.run({ arenaDay: day, seedBase: 0, fights: 0 });
    const leagues = (r.ok && r.leagues) || [];
    this.d.store.set('puzzle:arena-day', JSON.stringify({ day, leagues }));
    return leagues;
  }

  /** The arena's own message under the other leaderboard. */
  async updateArenaBoard(): Promise<void> {
    const { store, client, cfg } = this.d;
    const id = this.idOf('leaderboard');
    const day = this.today();
    const leagues = await this.leagues(day);
    if (!id || !leagues.length) return;
    const { show } = cfg.arena;
    const names = await this.names([...leagues.flatMap((l) => arenaDayBoard(store, day, l.league).slice(0, show)), ...arenaMonthBoard(store, day, leagues).slice(0, show)].map((x) => x.userId));
    const key = `puzzle:arena-board:${id}`;
    store.set(key, await showLeaderboard(client, id, store.get(key), arenaBoardView(store, day, leagues, names, show, this.now())));
  }

  /** Called every minute: posts the day's arena puzzles once, after the placement puzzle. */
  private async arenaTick(day: string): Promise<void> {
    const { store, site } = this.d;
    if (store.get('puzzle:arena-posted') === day) return;
    // Marked first: a post that fails is told once, not every minute.
    store.set('puzzle:arena-posted', day);
    const leagues = await this.leagues(day);
    if (!leagues.length) return;
    const yesterday = new Date(this.now() - 86_400_000).toISOString().slice(0, 10);
    const best = leagues.map((l) => [l.league, arenaDayBoard(store, yesterday, l.league)] as const).filter(([, b]) => b.length);
    const names = await this.names(best.map(([, b]) => b[0]!.userId));
    const winners = new Map(best.map(([l, b]) => [l, rankedLines(b.slice(0, 1), names, 1)[0]!]));
    const own = await this.channel('arena').catch(() => null);
    await (own ?? (await this.channel('daily')))!.send({ ...arenaPost(site, day, leagues, winners), allowedMentions: { parse: [] } } as never);
    await this.updateArenaBoard();
  }

  /** When to try again after main had data this server didn't have yet. */
  private joinAt = 0;

  /** Called every minute: once a day, yesterday's top builds of every league become opponents there. */
  private async joinTick(day: string): Promise<void> {
    const { store, github, run, cfg } = this.d;
    if (!github || !cfg.arena.join_per_day || store.get('puzzle:arena-joined') === day || this.now() < this.joinAt) return;
    // Marked first, like the post: a failure is told once.
    store.set('puzzle:arena-joined', day);
    const yesterday = new Date(this.now() - 86_400_000).toISOString().slice(0, 10);
    const top = (await this.leagues(day)).filter((l) => l.league !== RANDOM).flatMap((l) => store.arenaTop(yesterday, l.league, cfg.arena.join_from, cfg.arena.join_per_day));
    const names = await this.names(top.map((t) => t.user_id));
    const r = await joinTopBuilds({ store, run, ...github }, top.map((t) => ({ code: t.code, user_id: t.user_id, by: (names.get(t.user_id) ?? 'a player').replace(/\s+/g, ' ').trim() })), day, this.now());
    if (r.state === 'later') {
      store.set('puzzle:arena-joined', '');
      this.joinAt = this.now() + 10 * 60_000;
    } else if (r.state === 'open') await this.d.tell?.(`🏟️ ${r.count} top arena build${r.count === 1 ? '' : 's'} by players wait${r.count === 1 ? 's' : ''} to join the leagues: <${r.url}>`);
  }

  /** When to try again after giving the role failed. */
  private trainersAt = 0;

  /**
   * Called every minute: once a day is over, its best players get the trainer role (owner, 2026-12-30), for every day that wasn't
   * done yet. Their good entries from before they had it go to the officials, as if they'd had it then.
   */
  private async trainerTick(day: string): Promise<void> {
    const { store, cfg, site } = this.d;
    const role = this.idOf('trainer');
    if (!role || !cfg.trainer_top || this.now() < this.trainersAt) return;
    const days = store.puzzleDays(store.get('puzzle:trainers') ?? '', day);
    if (!days.length) return;
    // Everything below can be done twice without harm, so a failure is simply tried again.
    this.trainersAt = this.now() + 6 * 3_600_000;
    const guild = (await this.channel('leaderboard'))!.guild;
    for (const user of new Set(days.flatMap((d) => [false, true].flatMap((arena) => store.puzzleTop(d, arena, cfg.trainer_top))))) {
      const member = await guild.members.fetch(user).catch((e: { code?: number }) => {
        // Left the server.
        if (e.code === 10007) return null;
        throw e;
      });
      if (!member) continue;
      if (!member.roles.cache.has(role)) await member.roles.add(role, 'One of the best of a daily puzzle');
      for (const e of store.puzzleBestsOf(user)) {
        if (e.score < (e.league ? cfg.arena.review_from : cfg.review_from) || store.puzzleEntriesOf(e.code).some((x) => x.review !== 'none')) continue;
        await (await this.channel('review'))?.send({ ...reviewView(e, null, site), allowedMentions: { parse: [] } } as never);
        store.reviewPuzzle(e.id, 'pending', null);
      }
    }
    store.set('puzzle:trainers', days.at(-1)!);
    this.trainersAt = 0;
  }

  /** Called every minute: posts the day's puzzles once. */
  async tick(): Promise<void> {
    if (this.posting || !this.ready()) return;
    const day = this.today();
    const posted = await this.placementTick();
    if (!this.ready() || this.d.store.get('puzzle:posted') !== day || this.posting) return;
    this.posting = true;
    await this.quietly('giving the best players the trainer role', () => this.trainerTick(day));
    // The arena puzzles first: the search takes minutes, and only one job runs at a time. Entries wait their turn meanwhile.
    this.warming = (async () => {
      await this.arenaTick(day).catch((e) => this.d.problem('posting the arena puzzles', e));
      if (posted) await this.quietly("working out Optimize's arrangement of the daily puzzle", () => this.search(day));
    })();
    await this.warming;
    try {
      await this.joinTick(day);
    } catch (e) {
      await this.d.problem('adding players\' arena builds to their league', e);
    } finally {
      this.posting = false;
    }
  }

  /** The slow part of scoring, done before the first entry comes in. */
  private async search(day: string): Promise<void> {
    const o = await this.d.run({ seed: dailySeed(day), seedBase: 0, fights: 0, search: true });
    const of = o.ok && o.optimized ? puzzleOf(o.optimized) : null;
    if (o.ok && of) this.d.store.set(`puzzle:optimized:${of}`, o.optimized!);
  }

  /** True when it posted a new day's puzzle just now. */
  private async placementTick(): Promise<boolean> {
    const { store, cfg, site } = this.d;
    const day = this.today();
    let posted = false;
    if (this.posting || !this.ready() || store.get('puzzle:posted') === day) return posted;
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
      posted = true;
    } catch (e) {
      if ((e as { code?: number }).code === 10003) {
        // Somebody deleted a puzzle channel: that switches the puzzles off until setup runs again.
        for (const c of NEEDED) if (!(await this.channel(c).catch(() => null))) store.set(partKey(c), '');
        await this.d.problem('posting the daily puzzle', 'a puzzle channel was deleted, so the puzzles are off. `/puzzles setup` makes it again');
      } else await this.d.problem('posting the daily puzzle', e);
    } finally {
      this.posting = false;
    }
    return posted;
  }
}
