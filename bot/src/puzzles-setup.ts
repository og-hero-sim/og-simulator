/**
 * `/puzzles setup`: makes the puzzles' channels and roles, after showing the list. It only adds, and renames a channel of its own
 * whose name changed: nothing is deleted.
 */
import { ChannelType, type Client, type Guild, PermissionFlagsBits as P } from 'discord.js';
import type { BotConfig } from './config';
import { CHANNELS, type Part, type PuzzleChannel, partKey, setupButtons, setupList } from './puzzles';
import type { Store } from './store';

interface SetupDeps {
  cfg: BotConfig['puzzles'];
  client: Client;
  store: Store;
  /** Tells #mod-channel. */
  problem: (where: string, e: unknown) => Promise<void>;
}

type SetupReply = { content: string; components?: unknown[] };

const NEEDS: [bigint, string][] = [
  [P.ManageChannels, 'Manage Channels'],
  [P.ManageRoles, 'Manage Roles'],
];
/** What I need in the new channels. A bot can only hand out permissions it has itself. */
const MINE = [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory];

/** The Discord id of a channel or role setup made, or null. */
export const idOf = (store: Store, part: Part) => store.get(partKey(part)) || null;

/** What isn't there yet (never made, or deleted since). */
async function missingParts(d: SetupDeps, guild: Guild): Promise<Set<Part>> {
  const roles = await guild.roles.fetch();
  const channels = await guild.channels.fetch();
  const all: Part[] = ['trainer', 'official', 'category', ...CHANNELS];
  return new Set(all.filter((part) => {
    const id = idOf(d.store, part);
    return !id || !(part === 'trainer' || part === 'official' ? roles : channels).has(id);
  }));
}

async function lacking(guild: Guild): Promise<string[]> {
  const me = await guild.members.fetchMe({ force: true });
  return NEEDS.filter(([bit]) => !me.permissions.has(bit)).map(([, name]) => name);
}

/** Channels that still have the name they were made with before it changed. One the owner renamed stays as it is. */
async function oldNames(d: SetupDeps, guild: Guild): Promise<PuzzleChannel[]> {
  const channels = await guild.channels.fetch();
  return CHANNELS.filter((c) => d.cfg.channels[c].was && channels.get(idOf(d.store, c) ?? '')?.name === d.cfg.channels[c].was);
}

const rename = (d: SetupDeps) => d.client.user!.username !== d.cfg.bot_name;

/** The list to read before anything happens. */
export async function setupPlan(d: SetupDeps, guild: Guild, userId: string, officials: string | null): Promise<SetupReply> {
  const missing = await missingParts(d, guild);
  // A role picked now only matters while the review channel still has to be made.
  const role = missing.has('review') ? officials : null;
  const list = setupList(d.cfg, missing, role, rename(d), await oldNames(d, guild));
  if (!list.length) return { content: `Everything is there already: <#${idOf(d.store, 'daily')}>, <#${idOf(d.store, 'arena')}>, <#${idOf(d.store, 'results')}>, <#${idOf(d.store, 'leaderboard')}>, <#${idOf(d.store, 'review')}>.` };
  const lacks = await lacking(guild);
  const intro = ['**This is what I will do.** Nothing else on the server is changed, and nothing is deleted.', ...list];
  if (lacks.length) return { content: [...intro, '', `First give me: **${lacks.join(', ')}** (Server Settings > Roles > my role). Then type \`/puzzles setup\` again.`].join('\n') };
  return { content: intro.join('\n'), components: setupButtons(userId, role) };
}

/** Makes what's missing. Each id is saved at once, so a second try goes on where the first stopped. */
export async function createParts(d: SetupDeps, guild: Guild, officials: string | null): Promise<string> {
  const { cfg, store, client } = d;
  const missing = await missingParts(d, guild);
  const made = (part: Part, id: string) => store.set(partKey(part), id);
  const me = client.user!.id;
  const everyone = guild.roles.everyone.id;
  const reason = 'Placement puzzles (/puzzles setup)';
  try {
    if (missing.has('trainer')) made('trainer', (await guild.roles.create({ name: cfg.trainer_role, permissions: [], reason })).id);
    if (officials) made('official', officials);
    else if (missing.has('official')) made('official', (await guild.roles.create({ name: cfg.official_role, permissions: [], reason })).id);
    if (missing.has('category')) made('category', (await guild.channels.create({ name: cfg.category, type: ChannelType.GuildCategory, reason })).id);
    for (const c of await oldNames(d, guild)) await guild.channels.edit(idOf(d.store, c)!, { name: cfg.channels[c].name, topic: cfg.channels[c].topic, reason });
    for (const c of CHANNELS) {
      if (!missing.has(c)) continue;
      const mine = { id: me, allow: MINE };
      const permissionOverwrites =
        c === 'review' ? [{ id: everyone, deny: [P.ViewChannel] }, { id: idOf(d.store, 'official')!, allow: [P.ViewChannel] }, mine] : c === 'results' ? [mine] : [{ id: everyone, deny: [P.SendMessages] }, mine];
      made(c, (await guild.channels.create({ name: cfg.channels[c].name, topic: cfg.channels[c].topic, type: ChannelType.GuildText, parent: idOf(d.store, 'category')!, permissionOverwrites, reason })).id);
    }
  } catch (e) {
    await d.problem('making the puzzle channels', e);
    return 'Discord refused one of them (see the error here). What was made stays. Fix the permission and type `/puzzles setup` again: I go on from there.';
  }
  const lines = [
    `Done: <#${idOf(d.store, 'daily')}>, <#${idOf(d.store, 'arena')}>, <#${idOf(d.store, 'results')}>, <#${idOf(d.store, 'leaderboard')}>, <#${idOf(d.store, 'review')}>.`,
    `Give <@&${idOf(d.store, 'trainer')}> to players whose entries may train Optimize, and <@&${idOf(d.store, 'official')}> to whoever approves them.`,
  ];
  if (rename(d)) await client.user!.setUsername(cfg.bot_name).catch(async (e) => (await d.problem('changing my name', e), lines.push(`Discord didn't let me change my name. You can do it in the Developer Portal: **${cfg.bot_name}**.`)));
  return lines.join('\n');
}
