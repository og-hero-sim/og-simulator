/**
 * Posts a suggestion from a talk in #ask-claude in the suggestions forum, for the player (owner, 2027-01-02: "a suggestion made in a
 * conversation with claude … gets published to the real site without the user having to go make a post").
 *
 *   npm run ask-suggest -- <message> <file> [--from <message>,<message>]
 *
 * <message> is where the player agreed to the post or asked for it; it must still be open, and it gets the link as its answer.
 * --from names that player's messages with the idea and the pictures or videos (without it: the same message): they're quoted and
 * their files copied. The file's first line is the title, the rest says what should change, in plain words.
 * From there the post is a suggestion like any other (tools/suggestions/forum.ts).
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { creditLine } from '../../bot/src/suggested-by';
import { type Message, call, checkReply, readConfig } from '../suggestions/forum';
import { type AskOptions, answer, openChannel, readChannel, unanswered } from './channel';

const MB = 1024 * 1024;
/** Discord takes 10 MB per file and 10 files from a bot, and about 25 MB at once. */
const LIMIT = { file: 9.5 * MB, all: 24 * MB, files: 10 };
const MAX_TITLE = 100;

/** A player's words as a quote, without anything that would ping. */
const quote = (t: string) => t.trim().replace(/<@[!&]?\d+>/g, '@someone').replace(/@(everyone|here)/g, '$1').split('\n').map((l) => `> ${l}`).join('\n');

/** Makes the post and answers the player with its link. Returns the link. */
export async function suggest(channel: string, forum: string, id: string, file: string, from: readonly string[], o: AskOptions): Promise<string> {
  const fetchFn = o.fetchFn ?? fetch;
  const all = await readChannel(channel, fetchFn);
  const agreed = unanswered(all, o.me, o.mark).find((m) => m.id === id);
  if (!agreed) throw new Error(`${id} is not an open message of a player in the channel.`);
  const ideas = (from.length ? from : [id]).map((x) => {
    const m = all.find((y) => y.id === x);
    if (!m || m.author.id !== agreed.author.id) throw new Error(`${x} is not a message of the player who agreed.`);
    return m;
  });

  const [first = '', ...rest] = file.trim().split('\n');
  const words = [...o.privateWords, ...o.config.neverSay];
  const title = checkReply(first.replace(/^#+\s*/, ''), words);
  if (title.length > MAX_TITLE) throw new Error(`The title has ${title.length} characters, Discord takes ${MAX_TITLE}.`);
  const body = rest.join('\n').trim();
  if (!body) throw new Error('The file needs a title on its first line and the suggestion below it.');

  const form = new FormData();
  let size = 0;
  let copied = 0;
  let left = 0;
  for (const a of ideas.flatMap((m) => m.attachments)) {
    const res = await fetchFn(a.url);
    if (!res.ok) throw new Error(`Could not get ${a.filename}: ${res.status}`);
    const data = await res.blob();
    if (copied >= LIMIT.files || data.size > LIMIT.file || size + data.size > LIMIT.all) { left++; continue; }
    form.set(`files[${copied++}]`, data, a.filename);
    size += data.size;
  }

  const { guild_id } = await call<{ guild_id: string }>(`/channels/${channel}`, undefined, fetchFn);
  const server = `https://discord.com/channels/${guild_id}`;
  const content = checkReply([
    `${creditLine(agreed.author.global_name ?? agreed.author.username, agreed.author.id)} in [#ask-claude](<${server}/${channel}/${ideas[0]!.id}>)`,
    body,
    ideas.filter((m) => m.content.trim()).map((m) => quote(m.content)).join('\n\n'),
    left ? `-# ${left === 1 ? 'One file is' : `${left} files are`} too big to copy: see the talk.` : '',
  ].filter(Boolean).join('\n\n'), words);
  form.set('payload_json', JSON.stringify({ name: title, message: { content, allowed_mentions: { parse: [] } } }));
  const post = await call<Pick<Message, 'id'>>(`/channels/${forum}/threads`, form, fetchFn);

  const link = `${server}/${post.id}`;
  try {
    await answer(channel, id, `It's in the suggestions forum now: ${link}\nYou can add pictures, videos or details there. If something is unclear, I'll ask you there.`, null, o);
  } catch (e) {
    throw new Error(`The post is made (${link}), don't make it again. Only the answer with its link failed: answer by hand.`, { cause: e });
  }
  return link;
}

async function main(): Promise<void> {
  const [id = '', file = '', flag, from = ''] = process.argv.slice(2);
  if (!id || !file || (flag && (flag !== '--from' || !from))) {
    console.error('npm run ask-suggest -- <message> <file> [--from <message>,<message>]');
    process.exitCode = 2;
    return;
  }
  const { channel, options } = await openChannel();
  console.log(`Posted: ${await suggest(channel, readConfig().config.forum, id, readFileSync(file, 'utf8'), from.split(',').filter(Boolean), options)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
