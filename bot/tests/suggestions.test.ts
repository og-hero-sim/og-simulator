/** `!suggestions`: review the suggestions forum and make a handoff (owner, 2026-12-14). */
import { describe, expect, it } from 'vitest';
import { readEnv } from '../src/env';
import { loadConfig } from '../src/config';
import { Store } from '../src/store';
import { type ForumPost, handoffMarkdown, newRun, parseSuggestionButton, pendingPosts, postView, reviewRequest, summaryView } from '../src/suggestions';
import { type ModChannel, type SuggestionForum, loadRun, onReviewButton, startReview } from '../src/suggestions-discord';

const cfg = loadConfig();
const OWNER = '900000000000000001';
const BOT = '900000000000000002';

const post = (id: string, extra: Partial<ForumPost> = {}): ForumPost => ({
  id,
  title: `Idea ${id}`,
  url: `https://discord.com/channels/1/${id}`,
  author: 'Tocorn',
  createdAt: Number(id) * 1000,
  text: `Please add thing ${id}`,
  images: [],
  tags: [],
  reactedBy: [],
  ...extra,
});

function fakes(posts: ForumPost[], answer: unknown = { model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: '**Ask:** clear' }], usage: { input_tokens: 1000, output_tokens: 500 } }) {
  const sent: { id: string; content: string; components?: unknown[]; files?: { name: string; data: Buffer }[] }[] = [];
  const edits: { id: string; content: string }[] = [];
  const reacted: string[] = [];
  const removed: string[] = [];
  const requests: { model: string; output_config: unknown }[] = [];
  const forum: SuggestionForum = {
    posts: async () => posts,
    react: async (id, emoji) => void reacted.push(`${id}${emoji}`),
    remove: async (id) => void removed.push(id),
  };
  const mod: ModChannel = {
    send: async (m) => {
      const id = `m${sent.length + 1}`;
      sent.push({ id, ...m });
      return { id };
    },
    edit: async (id, m) => void edits.push({ id, content: m.content }),
  };
  const claude = { beta: { messages: { create: async (p: never) => (requests.push(p), answer) } } };
  const store = new Store();
  const deps = { cfg: cfg.suggestions, store, forum, mod, botId: BOT, claude, fetchBytes: async () => new Uint8Array([1, 2, 3]), now: () => Date.UTC(2026, 11, 14) };
  return { deps, sent, edits, reacted, removed, requests, store };
}

describe('suggestions config', () => {
  it('uses Opus for suggestions and keeps Sonnet for monster readings (owner)', () => {
    expect(cfg.suggestions.model).toBe('claude-opus-5-5');
    expect(cfg.claude.model).toBe('claude-sonnet-5-5');
  });

  it("The owner's reactions mark a post as handled, even when a moderator runs the review", () => {
    // The ids come from the server's env file, so nobody's Discord account is named in the public repo.
    expect(cfg.suggestions.reviewer_ids).toEqual([]);
    const base = { DISCORD_TOKEN: 'x', ANTHROPIC_API_KEY: 'x', LISTING_CHANNEL_ID: '1' };
    expect(readEnv(base).suggestionsReviewerIds).toEqual([]);
    const ids = readEnv({ ...base, SUGGESTIONS_REVIEWER_IDS: `${OWNER}, 900000000000000002` }).suggestionsReviewerIds;
    expect(ids).toEqual([OWNER, '900000000000000002']);
    expect(pendingPosts([post('1', { reactedBy: [OWNER] })], ['someone-else', ...ids])).toEqual([]);
  });
});

describe('pendingPosts', () => {
  it('drops posts the asker, the bot or a listed reviewer reacted to, oldest first', () => {
    const posts = [post('30'), post('10', { reactedBy: [OWNER] }), post('20', { reactedBy: ['555555555555'] }), post('40', { reactedBy: [BOT] })];
    expect(pendingPosts(posts, [OWNER, BOT]).map((p) => p.id)).toEqual(['20', '30']);
  });
});

describe('buttons and views', () => {
  it('parses choice and action buttons', () => {
    expect(parseSuggestionButton('ogb:sug:abc1:3:delete')).toEqual({ run: 'abc1', post: 3, choice: 'delete' });
    expect(parseSuggestionButton('ogb:sug:abc1:finish')).toEqual({ run: 'abc1', action: 'finish' });
    expect(parseSuggestionButton('ogb:mod:1:approve')).toBeNull();
  });

  it('every post starts as Add, caps the list and warns before deleting', () => {
    const run = newRun('r1', 'mod1', [post('1'), post('2'), post('3')], 2);
    expect(run.posts.map((p) => p.choice)).toEqual(['add', 'add']);
    expect(run.more).toBe(1);
    expect(postView(run, 0).content).toMatch(/Idea 1\*\* by Tocorn[\s\S]*> Please add thing 1[\s\S]*Now:\*\* 📥 Add to handoff/);
    run.posts[1]!.choice = 'delete';
    const s = summaryView(run);
    expect(s.content).toMatch(/2 pending posts \(1 more next run\)[\s\S]*Delete: 1[\s\S]*deletes 1 forum post for good/);
    expect(JSON.stringify(s.components)).toContain('Make handoff (delete 1)');
  });

  it('the handoff asks the Claude project to build them and keeps the links, never a mention', () => {
    const run = newRun('r1', 'mod1', [post('1', { images: ['https://cdn/x.png'], tags: ['UI'] }), post('2')], 10);
    run.posts[1]!.choice = 'skip';
    const md = handoffMarkdown(run, Date.UTC(2026, 11, 14), '**Ask:** a hero box');
    expect(md).toMatch(/^# Suggestions handoff, 2026-12-14/);
    expect(md).toContain('## Suggestions');
    expect(md).toContain('# Review by Claude');
    expect(md).toContain('https://discord.com/channels/1/1');
    expect(md).toContain('Picture: https://cdn/x.png');
    expect(md).not.toContain('Idea 2');
    expect(md).not.toMatch(/<@/);
  });

  it('the Claude request uses the suggestions model with adaptive thinking and the fallback', () => {
    const r = reviewRequest(cfg.suggestions, [post('1')], new Map([['1', [{ data: 'AAA', media_type: 'image/png' as const }]]]));
    expect(r.model).toBe('claude-opus-5-5');
    expect(r.thinking).toEqual({ type: 'adaptive' });
    expect(r.output_config).toEqual({ effort: 'high' });
    expect(r.fallbacks).toBe('default');
    expect(JSON.stringify(r.messages)).toContain('"type":"image"');
  });
});

describe('a review run', () => {
  it('lists pending posts, then Make handoff deletes, reacts, asks Opus and posts the file', async () => {
    const f = fakes([post('1'), post('2'), post('3'), post('4', { reactedBy: [OWNER] })]);
    expect(await startReview(f.deps, OWNER, 'mod1')).toBeNull();
    expect(f.sent.map((m) => m.content.split('\n')[0])).toEqual([
      expect.stringContaining('1/3 · Idea 1'),
      expect.stringContaining('2/3 · Idea 2'),
      expect.stringContaining('3/3 · Idea 3'),
      expect.stringContaining('Suggestions review'),
    ]);
    const runId = f.store.get('suggestions:open')!;
    await onReviewButton(f.deps, `ogb:sug:${runId}:1:skip`);
    const del = await onReviewButton(f.deps, `ogb:sug:${runId}:2:delete`);
    expect(del.view!.content).toContain('Now:** 🗑️ Delete post');
    expect(f.edits.at(-1)!.content).toMatch(/Add to handoff: 1 · ⏭️ Skip this time: 1 · 🗑️ Delete: 1/);

    f.store.set('claude:last_model', 'claude-sonnet-5-5');
    const done = await onReviewButton(f.deps, `ogb:sug:${runId}:finish`);
    expect(done.view!.components).toEqual([]);
    expect(f.removed).toEqual(['3']);
    expect(f.reacted).toEqual(['1📥']);
    expect(f.requests).toHaveLength(1);
    expect(f.requests[0]!.model).toBe('claude-opus-5-5');
    const last = f.sent.at(-1)!;
    expect(last.content).toMatch(/Handoff ready\*\* with 1 suggestion/);
    expect(last.files![0]!.name).toBe('suggestions-handoff-2026-12-14.md');
    const md = last.files![0]!.data.toString('utf8');
    expect(md).toContain('**Ask:** clear');
    expect(md).toContain('Idea 1');
    expect(md).not.toContain('Idea 2');
    // Counted in !usage, but monster readings' "last model" is untouched.
    expect(f.store.usage('2026-12')[0]!.model).toBe('claude-opus-5-5');
    expect(f.store.get('claude:last_model')).toBe('claude-sonnet-5-5');
    expect(loadRun(f.store, runId)!.state).toBe('finished');
    expect((await onReviewButton(f.deps, `ogb:sug:${runId}:0:skip`)).note).toMatch(/finished/);
  });

  it('a second !suggestions waits for the open review; Cancel changes nothing on Discord', async () => {
    const f = fakes([post('1')]);
    await startReview(f.deps, OWNER, 'mod1');
    expect(await startReview(f.deps, OWNER, 'mod1')).toMatch(/still open/);
    const runId = f.store.get('suggestions:open')!;
    const r = await onReviewButton(f.deps, `ogb:sug:${runId}:cancel`);
    expect(r.view!.content).toMatch(/Cancelled/);
    expect(f.removed).toEqual([]);
    expect(f.reacted).toEqual([]);
    expect(f.requests).toEqual([]);
  });

  it('says so when nothing is new or the forum is not set up', async () => {
    const f = fakes([post('1', { reactedBy: [BOT] })]);
    expect(await startReview(f.deps, OWNER, 'mod1')).toMatch(/No new suggestions/);
    expect(await startReview({ ...f.deps, forum: null }, OWNER, 'mod1')).toMatch(/SUGGESTIONS_FORUM_ID/);
  });

  it('still posts the handoff when Claude fails', async () => {
    const f = fakes([post('1')]);
    f.deps.claude.beta.messages.create = async () => {
      throw new Error('overloaded');
    };
    await startReview(f.deps, OWNER, 'mod1');
    await onReviewButton(f.deps, `ogb:sug:${f.store.get('suggestions:open')}:finish`);
    const last = f.sent.at(-1)!;
    expect(last.content).toMatch(/Claude review failed: overloaded/);
    expect(last.files![0]!.data.toString('utf8')).toContain('Idea 1');
  });
});
