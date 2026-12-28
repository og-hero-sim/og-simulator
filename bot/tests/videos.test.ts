/** Video submissions (owner, 2026-12-28): shrink, one ZIP under 30 MB, send to #mod-channel, react ✅. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChannelType, Collection } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { Bot } from '../src/discord';
import { Store } from '../src/store';
import { ffmpegShrinker, videoKbps } from '../src/video-shrink';
import { BadFile, type Shrinker, mediaKind, sameName, videoShare } from '../src/videos';
import { VideoSubmissions } from '../src/videos-discord';

const cfg = { ...loadConfig().videos, wait_min: 0 };
const MB = 1024 * 1024;
const dir = () => mkdtempSync(join(tmpdir(), 'ogb-video-'));

type File = { name: string; mb: number; type?: string };
function fakePost(id: string, forum: object, files: File[] = [], o: { archived?: boolean } = {}) {
  interface Msg { id: string; channel: unknown; author: { id: string } }
  const messages: Msg[] = [];
  const reacted: string[] = [];
  const t = {
    id, name: 'Raid 12M @everyone', guildId: 'g', ownerId: 'player', parentId: 'videos', parent: forum, createdTimestamp: Date.UTC(2026, 11, 28), archived: o.archived ?? false,
    setArchived: async (v: boolean) => void (t.archived = v),
    messages: { fetch: async () => new Collection([...messages].reverse().map((m) => [m.id, m])) },
  };
  const say = (mid: string, content: string, list: File[], author = 'player', at = Number(mid)): Msg => {
    const cache = new Collection<string, { emoji: { name: string }; me: boolean }>();
    const m = {
      id: mid, channel: t, channelId: id, content, cleanContent: content, createdTimestamp: at, system: false, webhookId: null, member: null,
      author: { id: author, bot: false, username: author, displayName: 'Player One' },
      attachments: new Collection(list.map((f, i) => [`${mid}-${i}`, { name: f.name, url: `${f.mb}:${f.name}`, contentType: f.type ?? null, size: f.mb * MB }])),
      reactions: { cache },
      react: async (e: string) => {
        if (t.archived) throw new Error('Thread is archived');
        reacted.push(mid);
        cache.set(e, { emoji: { name: e }, me: true });
      },
    };
    messages.push(m);
    return m;
  };
  say(id, 'my raid, 12.3M', files);
  return { t, say, messages, reacted };
}

function setup(o: { store?: Store; forumName?: string; refuseOver?: number; shrink?: Partial<Shrinker>; now?: number; wait?: number } = {}) {
  const forum = {
    id: 'videos', name: o.forumName ?? 'video-submissions', type: ChannelType.GuildForum,
    threads: { fetchActive: async () => ({ threads: threads.filter((t) => !t.archived) }), fetchArchived: async () => ({ threads: threads.filter((t) => t.archived), hasMore: false }) },
  };
  const threads = new Collection<string, ReturnType<typeof fakePost>['t']>();
  const sent: { content: string; files: { name: string; data: Buffer }[]; ping: string[] }[] = [];
  const problems: string[] = [];
  const shrunk: number[] = [];
  const workDir = dir();
  let down = false;
  const store = o.store ?? new Store();
  const v = new VideoSubmissions({
    cfg: { ...cfg, wait_min: o.wait ?? 0 }, client: { channels: { cache: new Collection([[forum.id, forum]]) } } as never, memory: store, ownerIds: ['99999'], workDir,
    now: () => o.now ?? Date.now(),
    mod: { send: async (m) => {
      if (m.files?.some((f) => f.data.length > (o.refuseOver ?? 20) * MB)) throw Object.assign(new Error('Request entity too large'), { code: 40005 });
      sent.push(m as never);
    } },
    problem: async (text) => problems.push(text),
    download: async (url, path) => {
      if (down) throw new Error('Download failed (503).');
      writeFileSync(path, Buffer.alloc(Number(url.split(':')[0]) * MB, 7));
    },
    shrink: {
      video: async (_from, to, max) => { shrunk.push(max); writeFileSync(to, Buffer.alloc(max, 1)); return 1000; },
      picture: async (_from, to) => writeFileSync(to, Buffer.alloc(MB / 2, 1)),
      ...o.shrink,
    },
  });
  const post = (id: string, files: File[] = [], po = {}) => {
    const p = fakePost(id, forum, files, po);
    threads.set(id, p.t);
    return p;
  };
  return { v, post, sent, problems, shrunk, store, workDir, forum, down: (x: boolean) => (down = x) };
}

const TWO_VIDEOS: File[] = [{ name: 'a.mp4', mb: 48 }, { name: 'b.mp4', mb: 47 }, { name: 'stats.png', mb: 1 }, { name: 'gear.jpg', mb: 1 }];

describe('video submissions', () => {
  it('knows the forum by name, and videos and pictures by type or ending', () => {
    expect(sameName('🎬 Video-Submissions', 'video submissions')).toBe(true);
    expect(sameName('suggestions', 'video submissions')).toBe(false);
    expect(mediaKind({ name: 'x.MOV', url: '', contentType: null })).toEqual({ kind: 'video', ext: 'mov' });
    expect(mediaKind({ name: 'x', url: '', contentType: 'video/mp4' })?.kind).toBe('video');
    expect(mediaKind({ name: 'x.png', url: '', contentType: 'image/png' })?.kind).toBe('picture');
    expect(mediaKind({ name: 'x.zip', url: '', contentType: 'application/zip' })).toBeNull();
  });

  it('fits two 48 MB videos and pictures in one ZIP under 20 MB, pings the owner, reacts ✅', async () => {
    const s = setup();
    const p = s.post('10', TWO_VIDEOS);
    await s.v.save(p.t as never);
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]!.files).toHaveLength(1);
    expect(s.sent[0]!.files[0]!.data.length).toBeLessThan(19 * MB);
    expect(s.sent[0]!.files[0]!.name).toBe('video-2026-12-28-raid-12m-everyone.zip');
    expect(s.sent[0]!.ping).toEqual(['99999']);
    expect(s.sent[0]!.content).toMatch(/^<@99999> 🎬 \*\*New video submission:\*\* Raid 12M everyone, by Player One\n<https:\/\/discord\.com\/channels\/g\/10>\n2 videos and 2 pictures, 97\.0 MB made into/);
    const text = s.sent[0]!.files[0]!.data.toString('latin1');
    for (const name of ['post.txt', '1-video.mp4', '2-video.mp4', '3-picture.png', '4-picture.jpg', '> my raid, 12.3M']) expect(text).toContain(name);
    expect(p.reacted).toEqual(['10']);
    expect(readdirSync(s.workDir)).toEqual([]);
  });

  it('sends a post once, also after a restart, and only what was added later', async () => {
    const s = setup();
    const p = s.post('10', TWO_VIDEOS);
    await s.v.catchUp();
    await setup({ store: s.store }).v.save(p.t as never);
    await s.v.catchUp();
    expect(s.sent).toHaveLength(1);
    p.say('20', 'one more', [{ name: 'late.png', mb: 1 }]);
    p.say('21', 'nice!', [{ name: 'meme.png', mb: 1 }], 'someone else');
    await s.v.catchUp();
    expect(s.sent).toHaveLength(2);
    expect(s.sent[1]!.content).toMatch(/More files in a video submission.*\n.*\n1 picture, 1\.0 MB/);
    expect(p.reacted).toEqual(['10', '20']);
  });

  it('marks the post itself when the files came in a later message, and ignores posts without files', async () => {
    const s = setup();
    const p = s.post('10');
    await s.v.save(p.t as never);
    expect([s.sent.length, p.reacted.length]).toEqual([0, 0]);
    p.say('11', '', [{ name: 'a.mp4', mb: 3 }]);
    await s.v.save(p.t as never);
    expect(p.reacted).toEqual(['10', '11']);
    expect(s.shrunk).toEqual([]); // small enough already: sent untouched
  });

  it('waits until the player has stopped adding files', async () => {
    const s = setup({ wait: 2, now: 1000 });
    const p = s.post('10', TWO_VIDEOS);
    await s.v.save(p.t as never);
    expect(s.sent).toHaveLength(0);
    const later = setup({ store: s.store, wait: 2, now: 10 + 2 * 60_000 });
    await later.v.save(p.t as never);
    expect(later.sent).toHaveLength(1);
  });

  it('uses smaller ZIPs when Discord refuses the size', async () => {
    const s = setup({ refuseOver: 10 });
    const p = s.post('10', TWO_VIDEOS);
    await s.v.save(p.t as never);
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]!.files.length).toBeGreaterThan(1);
    expect(s.sent[0]!.files.every((f) => f.data.length <= 9 * MB)).toBe(true);
    expect(s.sent[0]!.files.reduce((a, f) => a + f.data.length, 0)).toBeLessThan(30 * MB);
    expect(p.reacted).toEqual(['10']);
  });

  it('does not react when a video could not be saved, and names it', async () => {
    const s = setup({ shrink: { video: async () => { throw new BadFile("the file couldn't be read"); } } });
    const p = s.post('10', TWO_VIDEOS);
    await s.v.save(p.t as never);
    expect(s.sent[0]!.content).toMatch(/2 pictures[\s\S]*Not saved, get it from the post:\n- a\.mp4: the file couldn't be read/);
    expect(p.reacted).toEqual([]);
    await s.v.catchUp();
    expect(s.sent).toHaveLength(1);
  });

  it('tries again after a failed download, and reports it only once', async () => {
    const s = setup();
    const p = s.post('10', TWO_VIDEOS);
    s.down(true);
    await s.v.catchUp();
    await s.v.catchUp();
    expect(s.problems).toHaveLength(1);
    expect([s.sent.length, p.reacted.length]).toEqual([0, 0]);
    s.down(false);
    await s.v.catchUp();
    expect([s.sent.length, p.reacted.length]).toEqual([1, 1]);
  });

  it('shrinks many big pictures, and opens an archived post to react', async () => {
    const s = setup();
    const p = s.post('10', Array.from({ length: 8 }, (_, i) => ({ name: `${i}.png`, mb: 3 })), { archived: true });
    await s.v.catchUp();
    expect(s.sent[0]!.files[0]!.data.length).toBeLessThan(5 * MB);
    expect(p.reacted).toEqual(['10']);
    expect(p.t.archived).toBe(true);
  });

  it('starts from a new message in the forum, found by its name and still known after a rename', async () => {
    const s = setup();
    const bot = new Bot({ store: s.store, videos: s.v, client: {}, modChannelId: 'mod', listingChannelId: 'list', log: () => {} } as never);
    const p = s.post('10', TWO_VIDEOS);
    s.forum.name = 'raid-recordings';
    await bot.onMessage(p.messages[0] as never);
    await new Promise((r) => setTimeout(r, 50));
    expect(s.sent).toHaveLength(0);
    s.forum.name = 'Video Submissions';
    await bot.onMessage(p.messages[0] as never);
    await expect.poll(() => p.reacted, { timeout: 5000 }).toEqual(['10']);
    s.forum.name = 'raid-recordings';
    const q = s.post('30', TWO_VIDEOS);
    await bot.onMessage(q.messages[0] as never);
    await expect.poll(() => q.reacted, { timeout: 5000 }).toEqual(['30']);
  });

  it('never gives a video less than the minimum or more than one ZIP', () => {
    expect(videoShare(cfg, 19, 1, 0)).toBeLessThanOrEqual(19 * MB);
    expect(videoShare(cfg, 9, 2, 0)).toBeLessThanOrEqual(9 * MB);
    expect(videoShare(cfg, 19, 10, 0)).toBe(6 * MB);
  });
});

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

// The server gets ffmpeg from update.sh, which can be after this test first runs there.
describe.skipIf(!hasFfmpeg)('ffmpeg', () => {
  const make = (path: string, ...args: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', ...args, path]);
  const probe = (path: string) => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path]).toString().trim();

  it('makes a noisy phone recording fit, at a readable size', async () => {
    const d = dir();
    const from = join(d, 'in.mp4');
    make(from, 'testsrc2=size=1080x2340:rate=60:duration=4,noise=alls=40:allf=t', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', '-pix_fmt', 'yuv420p');
    const max = MB;
    expect(statSync(from).size).toBeGreaterThan(4 * max);
    const to = join(d, 'out.mp4');
    expect(await ffmpegShrinker(cfg).video(from, to, max)).toBeGreaterThan(500);
    expect(statSync(to).size).toBeLessThanOrEqual(max);
    expect(probe(to)).toBe('648,1404');
  }, 60_000);

  it('turns a picture into a JPEG', async () => {
    const d = dir();
    make(join(d, 'in.png'), 'testsrc2=size=400x800', '-frames:v', '1');
    await ffmpegShrinker(cfg).picture(join(d, 'in.png'), join(d, 'out.jpg'));
    expect(probe(join(d, 'out.jpg'))).toBe('400,800');
  });

  it("refuses something that isn't a video, such as a playlist pointing at another file", async () => {
    const d = dir();
    const from = join(d, 'x.mp4');
    writeFileSync(from, `#EXTM3U\n#EXT-X-TARGETDURATION:9\n#EXTINF:9,\nfile:///etc/hostname\n#EXT-X-ENDLIST\n`);
    await expect(ffmpegShrinker(cfg).video(from, join(d, 'out.mp4'), MB)).rejects.toBeInstanceOf(BadFile);
  });
});

it('leaves room for the sound and the encoder running ahead', () => {
  expect((videoKbps(9 * MB, 60) + 48) * 1000 * 62).toBeLessThan(9 * MB * 8);
});
