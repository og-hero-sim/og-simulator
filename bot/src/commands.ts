/**
 * The bot's slash commands for #mod-channel, and players' `/submit`: what Discord shows while someone types (`COMMANDS`) and what it suggests
 * for each box (`suggest`). What a command does is in mod.ts and discord.ts.
 */
import { ApplicationCommandOptionType as Type, ApplicationCommandType, ChannelType, PermissionFlagsBits, type RESTPostAPIChatInputApplicationCommandsJSONBody } from 'discord.js';
import type { Ticket } from './session';
import type { Store, StoredMonster } from './store';
import { DEFAULT_TEXTS, TEXT_KEYS, getOverrides } from './texts';
import { cut } from './words';

/** A command somebody ran: `/credit post` is { name: 'credit', sub: 'post' }. Users and channels come as their id. */
export interface CommandCall {
  name: string;
  sub: string | null;
  opts: Record<string, string>;
}

const text = (name: string, description: string) => ({ type: Type.String as const, name, description, required: true, autocomplete: true });
const sub = (name: string, description: string, options: object[] = []) => ({ type: Type.Subcommand as const, name, description, options });
const command = (name: string, description: string, options: object[] = []) =>
  ({
    type: ApplicationCommandType.ChatInput,
    name,
    description,
    options,
    // Keeps them out of ordinary players' lists. They also only answer in #mod-channel, whoever types them.
    default_member_permissions: String(PermissionFlagsBits.ManageThreads),
  }) as RESTPostAPIChatInputApplicationCommandsJSONBody;

/** The leagues of data/arena_leagues.yaml (a test compares them): Discord wants a fixed list. */
const league = (description: string) => ({ type: Type.String, name: 'league', description, choices: ['Master', 'Diamond', 'Platinum'].map((name) => ({ name, value: name.toLowerCase() })) });

const plus = (description: string) => ({ type: Type.Integer, name: 'plus', description, min_value: 0, max_value: 4 });

export const COMMANDS: RESTPostAPIChatInputApplicationCommandsJSONBody[] = [
  command('help', 'Every command and what it does'),
  command('pending', 'Monsters waiting for Approve, and approved ones not in a PR yet'),
  command('approve', 'Approve a waiting monster, or all of them', [text('submission', 'Pick one, or type its number')]),
  command('reject', 'Reject a monster, so its round is open again', [text('submission', 'Pick one, or type its number')]),
  command('pr', 'Put the approved monsters into a GitHub PR now'),
  command('ticket', 'Everything a submission had (answers, chat, screenshots), also after its thread is deleted', [text('submission', 'Pick one, or type its number')]),
  command('retry', 'Read submissions again from their saved screenshots (costs a reading each)', [text('submissions', 'Pick one, or type several numbers')]),
  command('usage', 'Which Claude model reads the screenshots, and what it costs', [
    { type: Type.String, name: 'per', description: 'Month if you leave this out', choices: [{ name: 'month', value: 'month' }, { name: 'week (last 4)', value: 'week' }, { name: 'day (last 30)', value: 'day' }] },
  ]),
  command('texts', 'Every popup and question text, with its name'),
  command('text', 'Popup and question texts', [
    sub('show', 'Show one text', [text('name', 'Which text')]),
    sub('change', 'Change one text (opens a box with the text in it)', [text('name', 'Which text')]),
    sub('reset', 'Put one text back to the original', [text('name', 'Which text')]),
  ]),
  command('suggestions', 'Copy every unfinished post of the suggestions forum into a file (uses no Claude tokens)'),
  command('clear-suggestions', 'List the finished suggestions, untick any to keep, then delete the rest'),
  command('leaderboard', 'The suggestion leaderboard', [
    sub('totals', 'What the leaderboard counts, and deleted posts to check'),
    sub('all', 'Every player with every suggestion that counts for them'),
    sub('channel', 'Pick the channel where players see it', [
      { type: Type.Channel, name: 'channel', description: 'Where to show it', required: true, channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement] },
    ]),
  ]),
  command('credit', 'Fix the suggestion leaderboard by hand', [
    sub('post', 'Count a post for a player', [text('post', 'Pick the post, or paste its number'), { type: Type.User, name: 'player', description: 'Who gets it', required: true }]),
    sub('nobody', "Don't count a post", [text('post', 'Pick the post, or paste its number')]),
    sub('extra', 'Suggestions from before Discord remembers, on top of the counted posts', [
      { type: Type.User, name: 'player', description: 'Who gets them', required: true },
      { type: Type.Integer, name: 'number', description: 'How many. Replaces the number you gave before', required: true, min_value: 0, max_value: 999 },
    ]),
  ]),
  command('puzzles', 'The daily random and arena puzzles', [
    sub('setup', 'Make the puzzle channels and roles. Shows the list first', [
      { type: Type.Role, name: 'officials', description: 'A role that may approve entries. Leave out to make a new one' },
    ]),
    sub('entries', 'A file with the approved arrangements, to train Optimize with'),
  ]),
  {
    ...command('ladder', 'The build ladder on the site: arena builds that all fight each other (server admins only)', [
      sub('add', 'Add arena builds to the build ladder', [
        { type: Type.String, name: 'codes', description: 'Codes or links from the Puzzle page, or build codes with the profile. Several: a space between', required: true, max_length: 6000 },
        { type: Type.String, name: 'name', description: "One build's name. Left out: what deals its most damage", max_length: 40 },
        { type: Type.String, name: 'player', description: 'Whose build it is. The site shows this', max_length: 40 },
        plus('The weapon of all of these at this +. Left out: as in the code'),
        { type: Type.String, name: 'sure', description: 'Add builds with a realistic score below 5% too', choices: [{ name: 'Yes', value: 'yes' }] },
      ]),
      sub('puzzle-builds', "Add the arena puzzles' builds", [league('Every league if you leave this out'), plus('Their weapons at this +. Left out: +0')]),
      sub('remove', 'Take a build out', [text('build', 'Type a place (#12), hero, name or player, then pick the build')]),
      sub('rename', 'Give a build another name', [
        text('build', 'Type a place (#12), hero, name or player, then pick the build'),
        { type: Type.String, name: 'name', description: "The new name, without the hero's. Left out: what deals its most damage", max_length: 40 },
      ]),
      sub('status', 'The ranking so far'),
    ]),
    default_member_permissions: String(PermissionFlagsBits.Administrator),
  },
];

/** The one command for players: it works in every channel. */
export const SUBMIT = {
  type: ApplicationCommandType.ChatInput,
  name: 'submit',
  description: 'Send your best from the Puzzle page: the random puzzle or an arena build',
  options: [
    { type: Type.String, name: 'code', description: 'Copy it with "Copy my best for Discord" on the Puzzle page', required: true, max_length: 600 },
    { type: Type.String, name: 'wrong', description: "Only if the simulator scores it wrong: what does the game do differently?", max_length: 300 },
  ],
} as RESTPostAPIChatInputApplicationCommandsJSONBody;

/** For players too, in every channel: the leagues' builds (arena-builds.ts). */
export const BUILDS = {
  type: ApplicationCommandType.ChatInput,
  name: 'builds',
  description: 'Every arena league build: pick one for its full setup and a link that opens it',
  options: [{ type: Type.String, name: 'build', description: 'Type a hero, league or player. Leave out for the whole list', autocomplete: true, max_length: 100 }],
} as RESTPostAPIChatInputApplicationCommandsJSONBody;

/** `/help`, made from the list above so the two can't differ. */
export const HELP = [
  '**Bot commands** (this channel only). Type `/` and pick one.',
  ...COMMANDS.flatMap((c) => {
    const subs = (c.options ?? []).filter((o) => o.type === Type.Subcommand);
    return subs.length ? subs.map((s) => `\`/${c.name} ${s.name}\`: ${s.description}`) : [`\`/${c.name}\`: ${c.description}`];
  }),
  '',
  '**For everyone, in any channel**',
  ...[SUBMIT, BUILDS].map((c) => `\`/${c.name}\`: ${c.description}`),
].join('\n');

/** One line of Discord's suggestion list. */
export interface Suggestion {
  name: string;
  value: string;
}

/** Discord shows at most 25, with names of up to 100 characters. */
const MAX = 25;

/** One line per submission: `#12 66-1 Young Frostfang`. */
function bySubmission(rows: readonly StoredMonster[]): Suggestion[] {
  const found = new Map<number, string[]>();
  for (const m of rows) found.set(m.submission_id, [...(found.get(m.submission_id) ?? []), `${m.chapter}-${m.wave} ${m.name || '?'}`]);
  return [...found].sort(([a], [b]) => b - a).map(([id, monsters]) => ({ name: `#${id} ${monsters.join(', ')}`, value: String(id) }));
}

function submissions(store: Store): Suggestion[] {
  return store.recentSubmissions().map((s) => {
    const monsters = store.monstersOf(s.id).map((m) => `${m.chapter}-${m.wave} ${m.name || '?'}`);
    // Without a monster yet, what the player said it is.
    const cw = monsters.length ? null : (JSON.parse(store.getSubmission(s.id)!.state_json) as Ticket).cw;
    return { name: `#${s.id} ${monsters.join(', ') || (cw ? `${cw.chapter}-${cw.wave}` : '')} (${s.status})`.replace('  ', ' '), value: String(s.id) };
  });
}

/** What Discord suggests for the box being typed in; `typed` is what's in it so far. */
export function suggest(store: Store, call: Pick<CommandCall, 'name' | 'sub'>, box: string, typed: string): Suggestion[] {
  let list: Suggestion[] = [];
  let find = typed.trim().toLowerCase();
  if (box === 'submissions') {
    // Several numbers: suggests the last one and keeps those before it.
    const [, before, last] = /^(.*[\s,])?([^\s,]*)$/s.exec(typed.trimStart())!;
    const kept = (before ?? '').trim();
    list = submissions(store).map((s) => (kept ? { name: `${kept} ${s.name}`, value: `${kept} ${s.value}` } : s));
    find = last!.toLowerCase();
  } else if (box === 'submission' && call.name === 'approve') {
    const waiting = store.byReview('pending');
    list = bySubmission(waiting);
    if (list.length) list.unshift({ name: `All waiting monsters (${waiting.length})`, value: 'all' });
  } else if (box === 'submission' && call.name === 'reject') list = bySubmission([...store.byReview('pending'), ...store.byReview('approved')]);
  else if (box === 'submission') list = submissions(store);
  else if (box === 'name') list = TEXT_KEYS.map((k) => ({ name: `${k}${getOverrides()[k] !== undefined ? ' ✏️' : ''}: ${DEFAULT_TEXTS[k].where}`, value: k }));
  else if (box === 'post') {
    // Newest first; for /credit nobody only posts that count now.
    list = store.suggestions().reverse().filter((p) => call.sub !== 'nobody' || p.approved).map((p) => ({ name: `${p.title || '(no title)'}${p.deleted ? ' (deleted)' : ''}`, value: p.id }));
  }
  return list
    .filter((s) => s.name.toLowerCase().includes(find) || s.value.includes(find))
    .slice(0, MAX)
    .map((s) => ({ ...s, name: cut(s.name) }))
    .filter((s) => s.value.length <= 100);
}
