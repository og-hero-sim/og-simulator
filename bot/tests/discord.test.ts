import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { PermissionFlagsBits } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { loadConfig } from '../src/config';
import { Bot, parseJunk, picturesFrom } from '../src/discord';
import type { Reading } from '../src/extract';
import { Store } from '../src/store';
import { ID } from '../src/ui';
import { fakeClaude } from './helpers';

const cfg = loadConfig();
// No chapter monsters: the real file fills up with merged bot data, and these tests start from an empty listing.
const data = { ...loadGameDataFromDir('data').data, chapter_monsters: [] };

const reading: Reading = {
  chapter: 66, wave: 1, wave_total: 12, chapter_name: 'Pitch-Black Crossroads',
  monsters: [{ name: 'Young Frostfang', hp: '45.84M', power: '5.14M', screenshots: [1], traits: [], bag: [{ item: 'Snowball', cells: ['A1'] }] }],
  items: [{ name: 'Snowball', screenshot: 2, rarity: null, damage: '85.4K', cooldown: 1.7, accuracy: 85, crit_chance: null, hits: null, block: null, uses_per_battle: null, tags: [], effect_text: null, unclear: null }],
  problems: [],
};

/** Just enough of Discord for the flow. */
function fakeDiscord() {
  const sent: { where: string; content: string; labels: string[] }[] = [];
  let n = 0;
  const messages = new Map<string, { edit: (x: unknown) => Promise<void> }>();
  const sendTo = (where: string) => async (x: { content: string; embeds?: { description: string }[]; components?: { components: { label: string }[] }[] }) => {
    const id = `m${++n}`;
    messages.set(id, { edit: async () => {} });
    sent.push({ where, content: x.content || (x.embeds ?? []).map((e) => e.description).join(''), labels: (x.components ?? []).flatMap((r) => r.components.map((b) => b.label)) });
    return { id };
  };
  const deleted: string[] = [];
  const created: { name: string; parent?: string; permissionOverwrites: { id: string; allow?: bigint[]; deny?: bigint[] }[] }[] = [];
  const edits: unknown[] = [];
  // The private submission channel (one per submission).
  const thread = { id: 'th1', deleted, toString: () => '<#th1>', send: sendTo('thread'), messages: { fetch: async (id: string) => messages.get(id) }, delete: async () => void deleted.push('th1'), permissionOverwrites: { edit: async (...x: unknown[]) => void edits.push(x) } };
  const guild = { id: 'g1', channels: { create: async (o: (typeof created)[number]) => (created.push(o), thread) } };
  const channel = { id: 'list', guild, parentId: 'cat1', send: sendTo('listing'), messages: { fetch: async (id: string) => messages.get(id) } };
  const client = { user: { id: 'bot1' }, channels: { fetch: async (id: string) => (id === 'list' ? channel : id === 'th1' ? thread : null) } };
  return { client, thread, sent, deleted, created };
}

const button = (customId: string, userId = 'u1') => {
  const replies: string[] = [];
  return {
    customId,
    user: { id: userId, username: 'player' },
    memberPermissions: { has: () => false },
    channel: null as unknown,
    replies,
    reply: async (x: { content: string }) => void replies.push(x.content),
    deferReply: async () => {},
    deferUpdate: async () => {},
    editReply: async (x: string) => void replies.push(x),
    showModal: async (m: { custom_id: string }) => void replies.push(`modal ${m.custom_id}`),
  };
};

/** The chapter-wave popup sent back. */
const cwModal = (mode: string, text: string, userId = 'u1') => {
  const replies: { content: string; components?: unknown }[] = [];
  return {
    customId: `ogb:cw:${mode}`,
    user: { id: userId, username: 'player' },
    fields: { getTextInputValue: () => text },
    replies,
    reply: async (x: { content: string; components?: unknown }) => void replies.push(x),
    deferReply: async () => {},
    editReply: async (x: string) => void replies.push({ content: x }),
  };
};

describe('Discord flow (fake Discord, fake Claude)', () => {
  it('picks image attachments and reads the junk box', () => {
    const atts = [
      { url: 'u1', name: 'a.png', contentType: 'image/png', size: 10 },
      { url: 'u2', name: 'b.txt', contentType: 'text/plain', size: 10 },
      { url: 'u3', name: 'c.jpg', contentType: null, size: 10 },
    ];
    expect(picturesFrom(atts as never, 'enemy').map((p) => p.url)).toEqual(['u1', 'u3']);
    expect(parseJunk('2')).toBe(2);
    expect(parseJunk('')).toBe(0);
    expect(parseJunk('x')).toBeNull();
  });

  it('step by step: thread, questions, reading, summary, saved and listed', async () => {
    const d = fakeDiscord();
    const store = new Store();
    const fixture = readFileSync(new URL('./fixtures/ch66-bag-tooltip.jpg', import.meta.url));
    const victory = readFileSync(new URL('./fixtures/ch66-power.jpg', import.meta.url));
    const fetchBytes = async (u: string) => (u.startsWith('power') ? victory : fixture);
    const bot = new Bot({ cfg, data, store, claude: fakeClaude(reading).client, client: d.client as never, fetchBytes, dataDir: null, listingChannelId: 'list', modChannelId: null, log: () => {} });
    await bot.refreshListing();
    expect(d.sent[0]!.content).toMatch(/0 of 2379/);

    const start = button(ID.steps);
    await bot.onButton(start as never);
    expect(start.replies[0]).toBe('modal ogb:cw:steps'); // chapter-wave first
    const cw = cwModal('steps', '66-1');
    await bot.onModal(cw as never);
    expect(cw.replies[0]!.content).toMatch(/<#th1>/);
    expect(d.sent.at(-1)!.content).toMatch(/gauntlet/);
    // A private channel: hidden from everyone but the player (and the bot).
    expect(d.created[0]).toMatchObject({ name: 'monster-1-66-1-player', parent: 'cat1' });
    const ow = d.created[0]!.permissionOverwrites;
    expect(ow.find((o) => o.id === 'g1')!.deny).toContain(PermissionFlagsBits.ViewChannel);
    expect(ow.find((o) => o.id === 'u1')!.allow).toContain(PermissionFlagsBits.AttachFiles);
    expect(ow.find((o) => o.id === 'bot1')!.allow).toContain(PermissionFlagsBits.ManageChannels);

    const press = async (action: string, userId = 'u1') => {
      const b = { ...button(`ogb:t:1:${action}`, userId), channel: d.thread };
      await bot.onButton(b as never);
      return b.replies;
    };
    expect(await press('no', 'someone-else')).toEqual(['Only the player who opened this can answer.']);
    await press('no');
    expect(d.sent.at(-1)!.content).toMatch(/^📍 \*\*Chapter 66, wave 1\*\*\n\*\*Step 1: the enemy bag\*\*.*\n• Tap the \*\*bag icon\*\* next to the enemy/);
    expect(d.sent.at(-1)!.content).not.toMatch(/[Gg]auntlet/);
    const msg = (content: string, files: number, url = 'f') => ({
      author: { id: 'u1', bot: false },
      channel: d.thread,
      content,
      attachments: new Map(Array.from({ length: files }, (_, i) => [String(i), { url: `${url}${i}`, name: `${i}.jpg`, contentType: 'image/jpeg', size: 1 }])),
    });
    await bot.onMessage(msg('', 1) as never);
    expect(d.sent.at(-1)!.content).toMatch(/Got 1 picture/);
    expect(d.sent.at(-1)!.labels).toEqual(['Redo']); // a wrong screenshot can go right away
    await press('done');
    await press('skip'); // no cards
    await press('skip'); // can't skip the victory screen
    await bot.onMessage(msg('', 1, 'power') as never);
    await press('done');
    await bot.onMessage(msg('0', 0) as never);
    const summary = d.sent.find((s) => /Young Frostfang/.test(s.content))!;
    expect(summary.content).toMatch(/Chapter 66-1/);
    expect(summary.labels).toEqual(['Looks right', 'Something is wrong', 'Cancel']);
    await press('confirm');
    expect(store.documented()).toEqual(new Set(['66-1']));
    expect(d.sent.some((s) => /Saved, thank you/.test(s.content))).toBe(true);
  });

  it('deletes a cancelled thread within seconds, even after a restart', async () => {
    const d = fakeDiscord();
    const store = new Store();
    const mk = () => new Bot({ cfg, data, store, claude: fakeClaude(null).client, client: d.client as never, fetchBytes: async () => new Uint8Array(), dataDir: null, listingChannelId: 'list', modChannelId: null, log: () => {} });
    const bot = mk();
    await bot.onModal(cwModal('steps', '70-1') as never);
    await bot.onButton({ ...button('ogb:t:1:cancel'), channel: d.thread } as never);
    // Cancel asks first.
    expect(d.sent.at(-1)).toMatchObject({ content: expect.stringMatching(/Close this submission\?/), labels: ['Yes, close it', 'No, keep going'] });
    await mk().closeDue(Date.now() + 3600_000);
    expect(d.deleted).toEqual([]);
    await bot.onButton({ ...button('ogb:t:1:close'), channel: d.thread } as never);
    expect(d.sent.at(-1)!.content).toMatch(/Closed: Cancelled by the player\. This channel will be deleted/);
    await mk().closeDue(Date.now()); // a fresh bot (as after a restart): not yet
    expect(d.deleted).toEqual([]);
    await mk().closeDue(Date.now() + cfg.discord.cancel_close_sec * 1000 + 1000);
    expect(d.deleted).toEqual(['th1']);
    await mk().closeDue(Date.now() + 3600_000);
    expect(d.deleted).toEqual(['th1']); // only once
  });

  it('both submit buttons check before any pictures', async () => {
    const d = fakeDiscord();
    const store = new Store();
    store.finish(store.createSubmission('x', false, 0), [{ chapter: 66, wave: 1, name: 'A', hp: 1, power: 1, power_estimated: 0, code: 'M' }], []);
    const bot = new Bot({ cfg, data, store, claude: fakeClaude(null).client, client: d.client as never, fetchBytes: async () => new Uint8Array(), dataDir: null, listingChannelId: 'list', modChannelId: null, log: () => {} });
    const b = button(ID.steps);
    await bot.onButton(b as never);
    expect(b.replies).toEqual(['modal ogb:cw:steps']);
    const dup = cwModal('steps', '66-1');
    await bot.onModal(dup as never);
    expect(dup.replies[0]!.content).toMatch(/66-1 was already sent and is waiting for review/);
    expect(store.openFor('u1')).toHaveLength(0); // no channel, no ticket
    const c = button(ID.chapter);
    await bot.onButton(c as never);
    expect(c.replies).toEqual(['modal ogb:cw:chapter']);
    const bad = cwModal('chapter', '300');
    await bot.onModal(bad as never);
    expect(bad.replies[0]!.content).toMatch(/Chapter 300 does not exist/);
    expect(d.created).toHaveLength(0);
    const check = cwModal('check', '41-1');
    await bot.onModal(check as never);
    expect(check.replies[0]!.content).toMatch(/66-1 \(same monsters/);
  });

  it('a full chapter: one channel, a batch per missing wave, then each wave read in turn (wave from the victory screen)', async () => {
    const d = fakeDiscord();
    const store = new Store();
    // Wave 2 of chapter 66 is already sent: the run skips it and says so.
    store.finish(store.createSubmission('x', false, 0), [{ chapter: 66, wave: 2, name: 'A', hp: 1, power: 1, power_estimated: 0, code: 'M' }], []);
    const fixture = readFileSync(new URL('./fixtures/ch66-bag-tooltip.jpg', import.meta.url));
    const victory = readFileSync(new URL('./fixtures/ch66-power.jpg', import.meta.url));
    // The player put wave 4 where wave 3 was asked: the victory screen wins.
    const claude = fakeClaude([reading, { ...reading, wave: 4 }, { ...reading, wave: 3 }]);
    const bot = new Bot({ cfg, data, store, claude: claude.client, client: d.client as never, fetchBytes: async (u) => (u.startsWith('power') ? victory : fixture), dataDir: null, listingChannelId: 'list', modChannelId: null, log: () => {} });
    const open = cwModal('chapter', '66');
    await bot.onModal(open as never);
    expect(open.replies[0]!.content).toMatch(/<#th1>/);
    expect(d.created[0]!.name).toBe('monster-2-ch66-player');
    expect(d.sent.at(-1)!.content).toMatch(/Chapter 66\*\* \(full chapter\)/);
    const press = (action: string, id = 2) => bot.onButton({ ...button(`ogb:t:${id}:${action}`), channel: d.thread } as never);
    const msg = (content: string, files: number, url = 'f') => ({
      author: { id: 'u1', bot: false },
      channel: d.thread,
      content,
      attachments: new Map(Array.from({ length: files }, (_, i) => [String(i), { url: `${url}${i}`, name: `${i}.jpg`, contentType: 'image/jpeg', size: 1 }])),
    });
    await press('no');
    expect(d.sent.at(-1)!.content).toMatch(/wave 1\*\* \(1 of 11\)/);
    await bot.onMessage(msg('junk 0', 1) as never);
    await bot.onMessage(msg('', 1, 'power') as never);
    await press('done');
    expect(d.sent.at(-1)!.content).toMatch(/Heads up: we just jumped from wave 1 to wave 3\.\*\* Wave 2 is already documented/);
    await bot.onMessage(msg('junk 0', 1) as never);
    await bot.onMessage(msg('', 1, 'power') as never);
    await press('done');
    for (let i = 0; i < 9; i++) await press('skip'); // waves 4-12
    expect(d.sent.at(-1)!.content).toMatch(/Already documented, so I did not ask for them: wave 2\.\*\*/);
    await press('more');
    await bot.onMessage(msg('junk 0', 1) as never);
    await bot.onMessage(msg('', 1, 'power') as never);
    await press('done');
    await press('confirm');
    // Three waves, read one after the other; each waits for "Looks right".
    expect(claude.calls).toHaveLength(1);
    expect(d.sent.at(-1)!.labels).toEqual(['Looks right', 'Something is wrong', 'Cancel']);
    await press('confirm', 3);
    expect(claude.calls).toHaveLength(2);
    expect(d.sent.some((s) => /sent as wave 3, but the victory screen says wave 4/.test(s.content))).toBe(true);
    await press('confirm', 4);
    await press('confirm', 5);
    expect([...store.documented()].sort()).toEqual(['66-1', '66-2', '66-3', '66-4']);
    expect(d.sent.some((s) => /All waves are done/.test(s.content))).toBe(true);
    expect(store.getSubmission(2)!.status).toBe('done');
    expect(store.openFor('u1')).toHaveLength(0);
  });

  it('limits open submissions per player', async () => {
    const d = fakeDiscord();
    const store = new Store();
    for (let i = 0; i < cfg.discord.max_open_per_player; i++) store.update(store.createSubmission('u1', false, 0), { thread_id: `c${i}` });
    const bot = new Bot({ cfg, data, store, claude: fakeClaude(null).client, client: d.client as never, fetchBytes: async () => new Uint8Array(), dataDir: null, listingChannelId: 'list', modChannelId: null, log: () => {} });
    const b = button(ID.chapter);
    await bot.onButton(b as never);
    expect(b.replies[0]).toMatch(/already have/);
  });
});

describe('saved submissions', () => {
  it('keeps screenshots and chat as they arrive, and !retry reads them again after the thread is gone', async () => {
    const d = fakeDiscord();
    const modSent: { content: string; labels: string[] }[] = [];
    const mod = { permissionOverwrites: { cache: new Map() }, send: async (x: { content: string; components?: { components: { label: string }[] }[] }) => void modSent.push({ content: x.content, labels: (x.components ?? []).flatMap((r) => r.components.map((b) => b.label)) }) };
    const client = { channels: { fetch: async (id: string) => (id === 'mod' ? mod : d.client.channels.fetch(id)) } };
    const store = new Store();
    const dataDir = mkdtempSync(`${tmpdir()}/ogb-`);
    const fixture = readFileSync(new URL('./fixtures/ch66-bag-tooltip.jpg', import.meta.url));
    const victory = readFileSync(new URL('./fixtures/ch66-power.jpg', import.meta.url));
    let online = true;
    const fetchBytes = async (u: string) => {
      if (!online) throw new Error('404 (Discord deleted it with the thread)');
      return u.startsWith('power') ? victory : fixture;
    };
    const claude = fakeClaude(reading);
    const bot = new Bot({ cfg, data, store, claude: claude.client, client: client as never, fetchBytes, dataDir, listingChannelId: 'list', modChannelId: 'mod', log: () => {} });
    await bot.onButton(button(ID.steps) as never);
    await bot.onModal(cwModal('steps', '66-1') as never);
    const press = (action: string) => bot.onButton({ ...button(`ogb:t:1:${action}`), channel: d.thread } as never);
    const msg = (content: string, files: number, url = 'f') => ({
      author: { id: 'u1', bot: false },
      channel: d.thread,
      content,
      attachments: new Map(Array.from({ length: files }, (_, i) => [String(i), { url: `${url}${i}`, name: `${i}.jpg`, contentType: 'image/jpeg', size: 1 }])),
    });
    await press('no');
    await bot.onMessage(msg('', 1) as never);
    await press('done');
    await press('skip');
    await bot.onMessage(msg('', 1, 'power') as never);
    await press('done');
    // Saved the moment they arrived, before any reading.
    const t = JSON.parse(store.getSubmission(1)!.state_json);
    expect(t.pictures.map((p: { file?: string }) => p.file && existsSync(p.file))).toEqual([true, true]);
    await press('cancel');
    await press('close');
    expect(store.ticketLog(1).some((l) => l.who === 'player' && /1 picture: 0\.jpg/.test(l.text))).toBe(true);
    expect(store.ticketLog(1).some((l) => l.who === 'bot' && /Step 1/.test(l.text))).toBe(true);

    online = false; // the thread and its attachments are gone
    expect(await bot.retry(1, 'yara')).toBe('#1: read again, posted below.');
    expect(claude.calls).toHaveLength(1);
    const note = modSent.find((m) => /read again by yara/.test(m.content))!;
    expect(note.content).toMatch(/#1 \*\*66-1\*\* from <@u1>[\s\S]*Young Frostfang/);
    expect(note.labels).toContain('Approve');
    expect(store.monstersOf(1)).toHaveLength(1);
    // Again: replaces its own monster instead of calling it a duplicate.
    expect(await bot.retry(1, 'yara')).toBe('#1: read again, posted below.');
    expect(store.monstersOf(1)).toHaveLength(1);
    expect(await bot.retry(7, 'yara')).toBe('#7: no such submission.');
  });
});

describe('errors reach #mod-channel', () => {
  it('posts a short error there (once per 10 minutes) and says why when it cannot post', async () => {
    const posted: string[] = [];
    const logs: string[] = [];
    const mod = { send: async (x: { content: string }) => void posted.push(x.content) };
    const client = { channels: { fetch: async (id: string) => (id === 'mod' ? mod : null) } };
    const bot = new Bot({ cfg, data, store: new Store(), claude: fakeClaude(null).client, client: client as never, fetchBytes: async () => new Uint8Array(), dataDir: null, listingChannelId: 'list', modChannelId: 'mod', log: (m) => void logs.push(m) });
    await bot.announceStart();
    expect(posted[0]).toMatch(/🟢 Bot started on `claude-sonnet-5-5` \(no GitHub token: data PRs are off\)/);
    await bot.error('reading submission #4', new Error('boom\nstack'), 0);
    await bot.error('reading submission #4', new Error('boom'), 60_000);
    expect(posted.slice(1)).toEqual(['⚠️ Error while reading submission #4: boom']);
    await bot.error('reading submission #4', new Error('boom'), 11 * 60_000);
    expect(posted).toHaveLength(3);
    expect(logs.some((l) => l.startsWith('reading submission #4: Error: boom'))).toBe(true);

    const blind = new Bot({ cfg, data, store: new Store(), claude: fakeClaude(null).client, client: { channels: { fetch: async () => Promise.reject(new Error('Missing Access')) } } as never, fetchBytes: async () => new Uint8Array(), dataDir: null, listingChannelId: 'list', modChannelId: '123', log: (m) => void logs.push(m) });
    await blind.announceStart();
    expect(logs.at(-1)).toMatch(/Can't post in MOD_CHANNEL_ID 123: Missing Access\. Check the id and that the bot can View Channel \+ Send Messages there\./);
  });
});
