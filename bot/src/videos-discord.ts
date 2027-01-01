/** Video submissions, the Discord side: watches the forum, sends each post's ZIP to #mod-channel and reacts when it's saved. */
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { ChannelType, type Client, type ForumChannel, type Message, type ThreadChannel } from 'discord.js';
import type { ModChannel } from './suggestions-discord';
import { allThreads, fetchAll, reactIn } from './suggestions-discord';
import { type PostFile, type PostInfo, type Shrinker, type VideosConfig, buildVideoZips, mediaKind, sameName, videoMessage } from './videos';
import { errorText } from './words';

interface VideoDeps {
  cfg: VideosConfig;
  client: Client;
  /** Remembers what was sent, so a restart never sends it twice. */
  memory: { get(key: string): string | null; set(key: string, value: string): void };
  mod: ModChannel;
  /** The owner's Discord ids, pinged with each file. */
  ownerIds: readonly string[];
  /** Where videos are worked on; emptied after each post. */
  workDir: string;
  shrink: Shrinker;
  download: (url: string, path: string) => Promise<void>;
  /** Tells #mod-channel that something went wrong. */
  problem: (text: string) => Promise<unknown>;
  now?: () => number;
}

const FORUM_KEY = 'videos:forum';
const savedKey = (messageId: string) => `videos:saved:${messageId}`;
/** Discord's "Request entity too large". */
const TOO_LARGE = 40005;
const isTooLarge = (e: unknown) => (e as { code?: number }).code === TOO_LARGE || (e as { status?: number }).status === 413;

const mediaOf = (m: Message) => [...m.attachments.values()].flatMap((a) => {
  const k = mediaKind(a);
  return k ? [{ ...k, name: a.name, url: a.url }] : [];
});

export class VideoSubmissions {
  private timers = new Map<string, NodeJS.Timeout>();
  /** One post at a time: the server has a single processor core. */
  private work: Promise<unknown> = Promise.resolve();

  constructor(private d: VideoDeps) {}

  /** Is this channel the forum? Known by its name at first, then by its id, so it can be renamed. */
  private isForum(ch: { id: string; name: string; type: ChannelType } | null | undefined): boolean {
    if (!ch || ch.type !== ChannelType.GuildForum) return false;
    const known = this.d.memory.get(FORUM_KEY);
    if (known === ch.id) return true;
    if (!sameName(ch.name, this.d.cfg.forum_name)) return false;
    // A new forum with the right name replaces one that was deleted.
    if (known && this.d.client.channels.cache.has(known)) return false;
    this.d.memory.set(FORUM_KEY, ch.id);
    return true;
  }

  /** The forum, once someone has made it and the bot can see it. */
  forum(): ForumChannel | null {
    for (const ch of this.d.client.channels.cache.values()) if (this.isForum(ch as ForumChannel)) return ch as ForumChannel;
    return null;
  }

  /** A message arrived: true when it's in the forum. */
  onMessage(m: Message): boolean {
    const t = m.channel as ThreadChannel;
    if (!this.isForum(t.parent as ForumChannel | null)) return false;
    if (m.author.id === t.ownerId && mediaOf(m).length) this.later(t, this.d.cfg.wait_min * 60_000);
    return true;
  }

  /** Saves the post after `ms`; another file in the meantime starts the wait again. */
  private later(t: ThreadChannel, ms: number) {
    clearTimeout(this.timers.get(t.id));
    this.timers.set(t.id, setTimeout(() => {
      this.timers.delete(t.id);
      void this.save(t);
    }, ms));
  }

  /** Saves whatever isn't saved yet: posts sent while the bot was off, and ones that failed before. */
  async catchUp(): Promise<void> {
    const f = this.forum();
    if (!f) return;
    for (const t of (await allThreads(f)).values()) if (!this.timers.has(t.id)) await this.save(t);
  }

  /** Sends a post's new files, then reacts. Problems are reported once and tried again by the next catchUp. */
  save(t: ThreadChannel): Promise<void> {
    const job = this.work.then(() => this.savePost(t)).catch(async (e) => {
      const why = errorText(e).slice(0, 200);
      const key = `videos:problem:${t.id}`;
      if (this.d.memory.get(key) === why) return;
      this.d.memory.set(key, why);
      await this.d.problem(`⚠️ I couldn't save the video post <#${t.id}> yet, I'll try again within the hour: ${why}`);
    });
    this.work = job.catch(() => {});
    return job;
  }

  private async savePost(t: ThreadChannel): Promise<void> {
    const { cfg, memory } = this.d;
    // Only the player who made the post: pictures in other people's comments aren't part of it.
    const own = (await fetchAll(t)).filter((m) => m.author.id === t.ownerId && !m.author.bot);
    const withFiles = own.filter((m) => mediaOf(m).length);
    const fresh = withFiles.filter((m) => !memory.get(savedKey(m.id)));
    if (fresh.length) {
      const wait = fresh.at(-1)!.createdTimestamp + cfg.wait_min * 60_000 - (this.d.now?.() ?? Date.now());
      if (wait > 0) return this.later(t, wait);
      await this.send(t, own, fresh, withFiles.length > fresh.length);
    }
    // The reaction comes last, and is made up for when it failed the first time.
    const done = withFiles.filter((m) => memory.get(savedKey(m.id)) === 'yes');
    const first = own.find((m) => m.id === t.id);
    if (first && !mediaOf(first).length && withFiles.length && done.length === withFiles.length) done.unshift(first);
    for (const m of done) if (!m.reactions.cache.some((r) => r.emoji.name === cfg.saved_emoji && r.me)) await reactIn(t, m, cfg.saved_emoji);
  }

  private async send(t: ThreadChannel, own: Message[], fresh: Message[], more: boolean): Promise<void> {
    const { cfg, memory } = this.d;
    await mkdir(this.d.workDir, { recursive: true });
    const dir = await mkdtemp(join(this.d.workDir, 'post-'));
    try {
      const files: PostFile[] = [];
      for (const m of fresh) {
        for (const f of mediaOf(m)) {
          const path = join(dir, `${files.length + 1}.${f.ext}`);
          await this.d.download(f.url, path);
          files.push({ name: f.name, kind: f.kind, ext: f.ext, path, messageId: m.id });
        }
      }
      const by = fresh[0]!;
      const info: PostInfo = {
        title: t.name,
        author: by.member?.displayName ?? by.author.displayName ?? by.author.username,
        url: `https://discord.com/channels/${t.guildId}/${t.id}`,
        createdAt: t.createdTimestamp ?? by.createdTimestamp,
        texts: own.map((m) => m.cleanContent.trim()).filter(Boolean),
      };
      const post = async (zipMb: number) => {
        const r = await buildVideoZips(files, info, cfg, zipMb, dir, this.d.shrink);
        const ping = [...this.d.ownerIds];
        // Discord's limit counts per file, so all parts go in one message.
        await this.d.mod.send({ content: videoMessage(r, info, ping, more), files: r.files, ping });
        return r;
      };
      const r = await post(cfg.max_file_mb).catch((e) => {
        if (!isTooLarge(e)) throw e;
        return post(cfg.small_file_mb);
      });
      for (const m of fresh) memory.set(savedKey(m.id), r.missing.some((x) => x.file.messageId === m.id) ? 'no' : 'yes');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
