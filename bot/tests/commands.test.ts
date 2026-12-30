/** Slash commands with suggestions while typing (owner, 2026-12-28), instead of the old `!` commands. */
import { afterEach, describe, expect, it } from 'vitest';
import { BUILDS, COMMANDS, SUBMIT, suggest } from '../src/commands';
import { loadConfig } from '../src/config';
import { Bot } from '../src/discord';
import { newTicket } from '../src/session';
import { Store } from '../src/store';
import { setOverrides, txt } from '../src/texts';
import { slash } from './helpers';

afterEach(() => setOverrides({}));

function monsters(n: number) {
  const store = new Store();
  for (let wave = 1; wave <= n; wave++) {
    const id = store.createSubmission('u', false, 0);
    store.update(id, { state_json: JSON.stringify(newTicket(id, 'u', 'questions')) });
    store.finish(id, [{ chapter: 66, wave, name: `Wolf ${wave}`, hp: null, power: null, power_estimated: 0, code: 'Mabcdefg' }], []);
  }
  return store;
}

function setup(store = new Store()) {
  const sent: { content: string }[] = [];
  const errors: string[] = [];
  const registered: unknown[][] = [];
  const mod = { id: 'mod', guildId: 'guild', send: async (m: { content: string }) => (sent.push(m), { id: 'x' }) };
  const world = { refuse: null as object | null };
  const client = {
    user: { id: 'bot' },
    application: { commands: { set: async (...a: unknown[]) => (world.refuse ? Promise.reject(world.refuse) : registered.push(a)) } },
    channels: { fetch: async (id: string) => (id === 'mod' ? mod : null) },
  };
  const bot = new Bot({ cfg: loadConfig(), data: {}, store, client, modChannelId: 'mod', listingChannelId: 'list', log: (m: string) => errors.push(m) } as never);
  return { bot, store, sent, errors, registered, mod, world };
}

describe('what Discord is told', () => {
  it("fits Discord's rules, and hides the commands from ordinary players", () => {
    const names = COMMANDS.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    const check = (o: { name: string; description: string; required?: boolean; options?: unknown[]; autocomplete?: boolean; choices?: unknown[] }) => {
      expect(o.name).toMatch(/^[a-z-]{1,32}$/);
      expect(o.description.length, o.name).toBeGreaterThan(0);
      expect(o.description.length, o.name).toBeLessThanOrEqual(100);
      expect(o.autocomplete && o.choices, o.name).toBeFalsy();
      const options = (o.options ?? []) as (typeof o)[];
      // Boxes that must be filled in come first.
      const required = options.map((x) => !!x.required);
      expect(required).toEqual([...required].sort((a, b) => Number(b) - Number(a)));
      options.forEach(check);
    };
    [...COMMANDS, SUBMIT, BUILDS].forEach((c) => check(c as never));
    // Players need these.
    expect([SUBMIT, BUILDS].map((c) => c.default_member_permissions)).toEqual([undefined, undefined]);
    const ladder = COMMANDS.find((c) => c.name === 'ladder')!;
    expect(ladder.default_member_permissions).toBe(String(1n << 3n)); // Administrator
    expect(COMMANDS.every((c) => c === ladder || c.default_member_permissions === String(1n << 34n))).toBe(true); // Manage Threads
  });

  it('registers them on the server at the start, and says so in #mod-channel when Discord refuses', async () => {
    const s = setup();
    await s.bot.registerCommands();
    expect(s.registered).toEqual([[[...COMMANDS, SUBMIT, BUILDS], 'guild']]);
    s.world.refuse = Object.assign(new Error('Missing Access'), { code: 50001 });
    await s.bot.registerCommands();
    expect(s.sent.at(-1)!.content).toMatch(/setting up the slash commands: Discord refused\. Add me to the server again/);
  });
});

describe('suggestions while typing', () => {
  const values = (l: { value: string }[]) => l.map((x) => x.value);

  it('/approve offers all, then the waiting monsters, and finds them by name, round or number', () => {
    const store = monsters(3);
    store.review(2, 'approved', 'm');
    const approve = (t: string) => suggest(store, { name: 'approve', sub: null }, 'submission', t);
    expect(approve('')).toEqual([{ name: 'All waiting monsters (2)', value: 'all' }, { name: '#3 66-3 Wolf 3', value: '3' }, { name: '#1 66-1 Wolf 1', value: '1' }]);
    expect(values(approve('wolf 1'))).toEqual(['1']);
    expect(values(approve('66-3'))).toEqual(['3']);
    expect(values(suggest(store, { name: 'reject', sub: null }, 'submission', ''))).toEqual(['3', '2', '1']);
    expect(suggest(new Store(), { name: 'approve', sub: null }, 'submission', '')).toEqual([]);
  });

  it('/retry keeps the numbers already typed', () => {
    expect(suggest(monsters(12), { name: 'retry', sub: null }, 'submissions', '3 12')).toEqual([{ name: '3 #12 66-12 Wolf 12 (done)', value: '3 12' }]);
  });

  it('never sends more than Discord takes', () => {
    const store = monsters(40);
    store.finish(40, [{ chapter: 1, wave: 1, name: 'x'.repeat(200), hp: null, power: null, power_estimated: 0, code: 'M' }], []);
    for (const [name, box] of [['approve', 'submission'], ['ticket', 'submission'], ['retry', 'submissions'], ['text', 'name']] as const) {
      const list = suggest(store, { name, sub: null }, box, '');
      expect(list.length).toBeGreaterThan(0);
      expect(list.length).toBeLessThanOrEqual(25);
      for (const s of list) expect(s.name.length).toBeLessThanOrEqual(100);
    }
  });

  it('/text offers the text names, /credit the posts by title', () => {
    const store = new Store();
    expect(values(suggest(store, { name: 'text', sub: 'show' }, 'name', 'junk question'))).toEqual(['ask.junk']);
    store.saveSuggestion({ id: '150000000000000001', title: 'Dark mode', authorId: 'a', approved: true });
    store.saveSuggestion({ id: '150000000000000002', title: 'Light mode', authorId: 'a', approved: false });
    expect(values(suggest(store, { name: 'credit', sub: 'post' }, 'post', 'mode'))).toEqual(['150000000000000002', '150000000000000001']);
    expect(values(suggest(store, { name: 'credit', sub: 'nobody' }, 'post', 'mode'))).toEqual(['150000000000000001']);
  });

  it('shows nothing outside #mod-channel', async () => {
    const { bot } = setup(monsters(1));
    const ask = async (channelId: string) => {
      let got: unknown[] = [];
      await bot.onAutocomplete({ channelId, commandName: 'ticket', options: { getFocused: () => ({ name: 'submission', value: '' }), getSubcommand: () => null }, respond: async (l: unknown[]) => void (got = l) } as never);
      return got;
    };
    expect(await ask('elsewhere')).toEqual([]);
    expect(await ask('mod')).toHaveLength(1);
  });
});

describe('running a command', () => {
  it('answers in #mod-channel only; elsewhere just the person who typed it is told', async () => {
    const s = setup(monsters(1));
    const other: unknown[] = [];
    const seen = await slash(s.bot, { id: 'elsewhere', send: async (m: never) => void other.push(m) }, 'approve', { submission: 'all' });
    expect(seen.private).toEqual(['Use this in <#mod>.']);
    expect(other).toEqual([]);
    expect(s.store.reviewOf(1)).toBe('pending');
    await slash(s.bot, s.mod, 'approve', { submission: 'all' });
    expect(s.store.reviewOf(1)).toBe('approved');
    expect(s.sent[0]!.content).toMatch(/boss approved 1 monster/);
  });

  it('still answers in the channel when the command took longer than Discord waits', async () => {
    const s = setup();
    await slash(s.bot, s.mod, 'help', {}, { expired: true });
    expect(s.sent[0]!.content).toMatch(/Bot commands/);
  });

  it('/text change opens a popup with the text in it, and saves what comes back', async () => {
    const s = setup();
    const seen = await slash(s.bot, s.mod, 'text change', { name: 'ask.junk' });
    expect(seen).toMatchObject({ deferred: false, modal: { custom_id: 'ogb:text:ask.junk' } });
    const send = (channelId: string) => s.bot.onModal({ customId: 'ogb:text:ask.junk', channelId, fields: { getTextInputValue: () => 'Line 1\nLine 2' }, reply: async (m: { content: string }) => void s.sent.push(m) } as never);
    await send('elsewhere');
    expect(txt('ask.junk')).not.toMatch(/Line 1/);
    await send('mod');
    expect(txt('ask.junk')).toBe('Line 1\nLine 2');
    expect(s.sent.at(-1)!.content).toMatch(/^Changed `ask.junk`/);
  });

  it('says so when a command fails', async () => {
    const s = setup();
    s.store.byReview = () => {
      throw new Error('disk full');
    };
    await slash(s.bot, s.mod, 'pending');
    expect(s.sent.map((m) => m.content)).toEqual([expect.stringMatching(/running \/pending: disk full/), expect.stringMatching(/Something went wrong/)]);
  });
});
