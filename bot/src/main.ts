/** Starts the Overgeared Hero Simulator bot. Run on the server by systemd (deploy/og-bot.service). */
import { createWriteStream, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import Anthropic from '@anthropic-ai/sdk';
import { Client, Events, GatewayIntentBits, Partials, type TextChannel } from 'discord.js';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { AskClaude, type Asked } from './ask-claude';
import { loadConfig } from './config';
import { Bot } from './discord';
import { readEnv } from './env';
import { GitHub } from './github';
import { Ladder } from './ladder';
import { ownCodes, ownList } from './ladder-discord';
import { ladderRules } from './ladder-rules';
import { ladderRunner } from './ladder-runner';
import { puzzleRunner, withDraws } from './puzzle-runner';
import { keepPullsOut } from './no-pulls';
import { Puzzles } from './puzzles-discord';
import { Requests } from './requests';
import { Store } from './store';
import { discordForum } from './suggestions-discord';
import { ffmpegShrinker } from './video-shrink';
import { VideoSubmissions } from './videos-discord';
import { Waker, wakeBy } from './wake';

const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);

async function main() {
  const cfg = loadConfig();
  const env = readEnv();
  cfg.suggestions.reviewer_ids.push(...env.suggestionsReviewerIds);
  const loaded = loadGameDataFromDir(env.gameDataDir);
  if (!loaded.ok) throw new Error(`Game data has errors: ${loaded.errors.map((e) => e.message).join('; ')}`);
  mkdirSync(env.dataDir, { recursive: true });
  const store = new Store(join(env.dataDir, 'bot.sqlite'));
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
    partials: [Partials.Channel],
    // Sending a ZIP of videos takes longer than the usual 15 seconds.
    rest: { timeout: 180_000 },
  });
  keepPullsOut(client.rest);
  const claude = new Anthropic({ apiKey: env.anthropicKey });
  const modChannelId = env.modChannelId;
  const modSend = async (msg: Parameters<TextChannel['send']>[0]) => ((await client.channels.fetch(modChannelId!)) as TextChannel).send(msg);
  const videoDir = join(env.dataDir, 'video-work');
  // Left over when the bot was stopped in the middle of a video: that post is done again.
  rmSync(videoDir, { recursive: true, force: true });
  const videos = modChannelId
    ? new VideoSubmissions({
        cfg: cfg.videos,
        client,
        memory: store,
        ownerIds: cfg.suggestions.reviewer_ids,
        workDir: videoDir,
        shrink: ffmpegShrinker(cfg.videos),
        mod: { send: (m) => modSend({ content: m.content, files: (m.files ?? []).map((f) => ({ attachment: f.data, name: f.name })), allowedMentions: { parse: [], users: m.ping ?? [] } }) },
        problem: (text) => modSend({ content: text, allowedMentions: { parse: [] } }),
        download: async (url, path) => {
          const res = await fetch(url);
          if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}).`);
          await pipeline(Readable.fromWeb(res.body as ReadableStream), createWriteStream(path));
        },
      })
    : null;
  const github = env.githubToken ? new GitHub({ token: env.githubToken, repo: cfg.export.repo, base: cfg.export.base }) : null;
  const puzzles: Puzzles = new Puzzles({
    cfg: cfg.puzzles,
    site: cfg.site,
    client,
    store,
    run: withDraws(puzzleRunner(env.gameDataDir, cfg.puzzles.timeout_min * 60_000), () => ladder.draws()),
    problem: (where, e) => bot.error(where, e),
    github: github && { gh: github, base: cfg.export.base },
    tell: (text) => bot.mod(text),
  });
  const ladder: Ladder = new Ladder({
    cfg: cfg.ladder,
    data: loaded.data,
    store,
    runner: ladderRunner(env.gameDataDir, cfg.ladder.cpu_pct, { stuckMs: cfg.ladder.stuck_s * 1000 }),
    rules: ladderRules(env.gameDataDir),
    github,
    tell: (text, ping) => bot.mod(text, [], ping),
    problem: (where, e) => bot.error(where, e),
  });
  const waker = env.claudeWake && new Waker({ wake: wakeBy(env.claudeWake.url, env.claudeWake.token), everyS: cfg.claude_wake.every_s, problem: (e) => bot.error('waking Claude', e) });
  const ask: AskClaude = new AskClaude({
    cfg: cfg.ask_claude,
    wake: waker && (() => waker.soon('ask-claude')),
    latest: async (): Promise<Asked[]> => [...(await ((await client.channels.fetch(cfg.ask_claude.channel_id)) as TextChannel).messages.fetch({ limit: 100 })).values()],
  });
  const bot: Bot = new Bot({
    ask,
    waker,
    ladder,
    ladderPublished: !!github,
    videos,
    puzzles,
    cfg,
    data: loaded.data,
    store,
    claude,
    client,
    dataDir: env.dataDir,
    listingChannelId: env.listingChannelId,
    modChannelId: env.modChannelId,
    log,
    suggestionsForum: env.suggestionsForumId ? discordForum(client, env.suggestionsForumId, cfg.suggestions.done_emoji, store) : null,
    github,
    fetchBytes: async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Download failed (${res.status}).`);
      return new Uint8Array(await res.arrayBuffer());
    },
  });

  const requests = new Requests(join(env.dataDir, 'requests'), {
    suggestions: (say) => bot.copySuggestions(say),
    entries: async (say) => {
      const r = await puzzles.entries();
      await say({ content: r.content, files: r.files?.map((f) => ({ name: f.name, data: f.attachment })) });
    },
  });

  client.once(Events.ClientReady, async (c) => {
    log(`Logged in as ${c.user.tag}`);
    await bot.registerCommands();
    await bot.announceStart();
    await bot.refreshListing().catch((e) => bot.error('posting the listing', e));
    // update.sh checks this file to decide whether a new version started cleanly.
    const beat = () => writeFileSync(join(env.dataDir, 'heartbeat'), String(Date.now()));
    beat();
    setInterval(beat, 30_000);
    void bot.catchUpSuggestions().catch((e) => bot.error('marking finished suggestions', e)).then(() => bot.updateLeaderboard());
    setInterval(() => void bot.updateLeaderboard(), cfg.suggestions.leaderboard.every_min * 60_000);
    setInterval(() => void bot.sweepIdle().catch((e) => bot.error('closing idle submissions', e)), 30 * 60_000);
    const closing = () => void bot.closeDue().catch((e) => bot.error('deleting finished threads', e));
    closing();
    setInterval(closing, 5_000);
    const videoCatchUp = () => void videos?.catchUp().catch((e) => bot.error('looking for video submissions', e));
    videoCatchUp();
    setInterval(videoCatchUp, 60 * 60_000);
    void ask.catchUp().catch((e) => bot.error('reading the ask-claude channel', e));
    const puzzleDay = () => void puzzles.tick().catch((e) => bot.error('posting the daily puzzle', e));
    puzzleDay();
    setInterval(puzzleDay, 60_000);
    void ladder.addOwn(ownList(loaded.data), ownCodes()).then(() => ladder.check()).catch((e) => bot.error('checking the build ladder', e))
      // At once, so the site says it's calculating soon after an update.
      .then(() => ladder.publish()).catch((e) => bot.error('publishing the build ladder', e));
    setInterval(() => void ladder.work().catch((e) => bot.error('fighting for the build ladder', e)), 5_000);
    setInterval(() => void ladder.publish().catch((e) => bot.error('publishing the build ladder', e)), cfg.ladder.publish_min * 60_000);
    setInterval(() => void requests.tick().catch((e) => bot.error('answering a question from the server', e)), 5_000);
    // Approved monsters → a data PR, once a day (config export.every_hours).
    setInterval(() => void bot.exportIfDue().catch((e) => bot.error('making the data PR', e)), 60 * 60_000);
  });
  client.on(Events.InteractionCreate, (i) => {
    const work = i.isButton() ? bot.onButton(i) : i.isStringSelectMenu() ? bot.onSelect(i) : i.isModalSubmit() ? bot.onModal(i) : i.isChatInputCommand() ? bot.onCommand(i) : i.isAutocomplete() ? bot.onAutocomplete(i) : null;
    work?.catch((e) => bot.error('handling a button, popup or command', e));
  });
  client.on(Events.ThreadDelete, (t) => bot.onThreadDelete(t));
  client.on(Events.MessageCreate, (m) => void bot.onMessage(m).catch((e) => bot.error('handling a message', e)));

  const stop = () => {
    log('Stopping');
    void client.destroy().finally(() => {
      store.close();
      process.exit(0);
    });
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  await client.login(env.discordToken);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
