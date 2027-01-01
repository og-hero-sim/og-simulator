/**
 * Nothing the bot says in Discord shows a pull request (owner, 2027-01-01: "dont post my pull requests in discord").
 * The messages don't mention them in the first place; this cleans whatever slips through, at the one place every message,
 * edit and answer passes on its way out.
 */
const LINK = /<?(?:https?:\/\/)?(?:www\.|api\.)?github\.com\/(?:repos\/)?[\w.-]+\/[\w.-]+\/(?:pulls?|compare)(?:\/[^\s<>)\]]*)?>?/gi;
/** "PR 70", "PR: 70" and lists: "PRs 70, 71 and 72", "PR #70 and #71", but not the 3 of "PR 70, 3 new pets". The same in tools/discord-patch-notes.ts and tools/discord-suggestion-replies.ts. */
const NUMBER = /\b(?:(?:PRs|pull requests)[\s:]*(?:number\s*|no\.?\s*)?#?\d+(?:\s*(?:,?\s*and|[,&\/])\s*#?\d+\b(?!%|\.\d))*|(?:PR|pull request)[\s:]*(?:number\s*|no\.?\s*)?#?\d+(?:\/#?\d+|\s*(?:,?\s*and|[,&\/])\s*#\d+)*)/gi;
/** The address in an error of github.ts: "GitHub GET /pulls/70: 502 …". */
const ERROR = /\bGitHub [A-Z]+ \/(?:pulls|issues)\/\d+(?:\/\w+)?/g;

export const withoutPulls = (text: string) => text.replace(LINK, '(link removed)').replace(NUMBER, 'an update').replace(ERROR, 'GitHub');

/** The same for every text in a message: content, embeds, buttons. */
function clean(x: unknown): unknown {
  if (typeof x === 'string') return withoutPulls(x);
  if (Array.isArray(x)) return x.map(clean);
  if (x && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype) return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, clean(v)]));
  return x;
}

/** Everything discord.js sends goes through `request` of its REST client. */
export function keepPullsOut(rest: { request(o: never): Promise<unknown> }): void {
  const send = rest.request.bind(rest) as (o: { body?: unknown }) => Promise<unknown>;
  rest.request = ((o: { body?: unknown }) => send(o.body ? { ...o, body: clean(o.body) } : o)) as never;
}
