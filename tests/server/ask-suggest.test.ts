/** Making a suggestion post for a player from a talk in #ask-claude (tools/ask-claude/suggest.ts). */
import { describe, expect, it } from 'vitest';
import { suggestedBy } from '../../bot/src/suggested-by';
import { suggest } from '../../tools/ask-claude/suggest';

const user = (id: string) => ({ id, username: `u${id}`, global_name: id === '55' ? 'Mor[t]us' : null, bot: id === '1' });
const msg = (id: string, author: string, content: string, to?: string, files: { url: string; filename: string }[] = []) => ({ id, type: to ? 19 : 0, content, author: user(author), timestamp: '2027-01-02T08:00:00.000Z', attachments: files, ...(to ? { message_reference: { message_id: to } } : {}) });
const TALK = [
  msg('10', '55', 'Rename builds <@7> @everyone\nplease', undefined, [{ url: 'https://cdn/small', filename: 'a.png' }, { url: 'https://cdn/big', filename: 'b.mp4' }]),
  msg('11', '1', 'Shall I post it?', '10'),
  msg('12', '66', 'Other idea'),
  msg('13', '55', 'Yes do it'),
  msg('14', '1', '💭 Thinking…', '13'),
];
const FILE = '# Rename ladder builds\n\nA name says what a build does.';

function discord() {
  const posts: { name: string; message: { content: string; allowed_mentions: object } }[] = [];
  const files: string[] = [];
  const said: string[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    const path = String(url).replace('https://discord.com/api/v10', '');
    if (path.startsWith('https://cdn/')) return new Response(new Uint8Array(path.endsWith('big') ? 10 * 1024 * 1024 : 3));
    if (init?.method === 'DELETE') return new Response(null, { status: 204 });
    if (path === '/channels/forum/threads') {
      const form = init!.body as FormData;
      expect(init!.headers).not.toHaveProperty('Content-Type');
      posts.push(JSON.parse(String(form.get('payload_json'))));
      files.push(...[...form.entries()].filter(([, v]) => v instanceof File).map(([k, v]) => `${k} ${(v as File).name}`));
      return new Response(JSON.stringify({ id: '900' }));
    }
    if (init?.method === 'POST') said.push(JSON.parse(String(init.body)).content);
    return new Response(JSON.stringify(path === '/channels/5' ? { guild_id: '9' } : init?.method === 'POST' ? { id: '999' } : [...TALK].reverse()));
  }) as typeof fetch;
  return { posts, files, said, o: { me: '1', mark: '💭', config: { owner: '7', neverPing: [], neverSay: ['SecretClan'] }, privateWords: ['Surname'], fetchFn } };
}

describe('a suggestion from #ask-claude', () => {
  it("is posted with the player's name, words and files, pings nobody, and the player gets the link", async () => {
    const d = discord();
    expect(await suggest('5', 'forum', '13', FILE, ['10'], d.o)).toBe('https://discord.com/channels/9/900');
    const { name, message } = d.posts[0]!;
    expect(name).toBe('Rename ladder builds');
    expect(suggestedBy(message.content)).toBe('55');
    expect(message.content).toContain('[Mor t us]');
    expect(message.content).toContain('A name says what a build does.\n\n> Rename builds @someone everyone\n> please');
    expect(message.content).toContain('One file is too big to copy');
    expect(message.allowed_mentions).toEqual({ parse: [] });
    expect(d.files).toEqual(['files[0] a.png']);
    expect(d.said).toEqual([expect.stringContaining('https://discord.com/channels/9/900')]);
  });

  it("needs that player's open yes and own messages, a title, a text, and nothing private", async () => {
    for (const [id, file, from] of [['10', FILE, []], ['13', FILE, ['12']], ['13', FILE, ['11']], ['13', '# Only a title', ['10']], ['13', `${'x'.repeat(101)}\n\ny`, ['10']], ['13', `${FILE} SecretClan`, ['10']], ['13', `${FILE} ${'x'.repeat(2000)}`, ['10']]] as [string, string, string[]][]) {
      const d = discord();
      await expect(suggest('5', 'forum', id, file, from, d.o), `${id} ${file.slice(0, 20)} ${from}`).rejects.toThrow();
      expect([d.posts, d.said]).toEqual([[], []]);
    }
  });
});
