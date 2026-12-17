/** Puts approved monsters into the simulator's data with a GitHub pull request (one open bot PR at a time). */
import type { BotConfig } from './config';
import { appendEntries, describe, idsIn, toEntry } from './export';
import type { GitHub } from './github';
import type { Store, StoredMonster } from './store';

const HEADER = '# Chapter monsters collected by the Discord bot. See bot/README.md.\n';
const KEY_PR = 'export:pr';
export const KEY_LAST = 'export:last';

export interface ExportResult {
  count: number;
  pr?: number;
  url?: string;
  /** Added to the bot's PR that was already open. */
  addedTo?: boolean;
}

function body(rows: StoredMonster[], store: Store): string {
  const notes = [...new Set(rows.map((r) => r.submission_id))].flatMap((id) => store.itemNotes(id));
  return [
    '## What',
    'Chapter monsters approved by moderators in #mod-channel, added to `data/chapter_monsters.yaml` by the monster bot.',
    'Each entry\'s `code` opens it in Developer → Monster builder. They are not used in battles yet.',
    '',
    ...describe(rows).map((l) => `- ${l}`),
    '',
    ...(notes.length
      ? ['### Unclear item text', ...notes.map((n) => `- **${n.item}**: "${n.text}" (${n.unclear}) → ${n.explanation ? `explained by ${n.explained_by}: ${n.explanation}` : '_not explained yet_'}`), '']
      : []),
    '## Patch notes',
    '```text',
    '```',
  ].join('\n');
}

export async function exportApproved(store: Store, gh: GitHub, cfg: BotConfig, now = Date.now()): Promise<ExportResult> {
  const rows = store.byReview('approved');
  store.set(KEY_LAST, String(now));
  if (!rows.length) return { count: 0 };
  const e = cfg.export;

  // Keep adding to the bot's own PR while it's open, so two bot PRs never fight over the end of the file.
  let pr: number | null = Number(store.get(KEY_PR)) || null;
  let branch: string | null = null;
  if (pr) {
    const p = await gh.pull(pr).catch(() => null);
    if (p && p.state === 'open') branch = p.head.ref;
    else pr = null;
  }
  if (!branch) {
    branch = `bot/monsters-${new Date(now).toISOString().slice(0, 10)}-${now % 100000}`;
    await gh.createBranch(branch, await gh.headSha());
  }

  const file = await gh.readFile(e.path, branch);
  const text = file?.text ?? HEADER;
  const gauntlet = (id: number) => store.getSubmission(id)?.gauntlet === 1;
  const taken = idsIn(text);
  const entries = rows.map((r) => toEntry(r, gauntlet(r.submission_id), taken, store.itemNotes(r.submission_id)));
  await gh.writeFile(e.path, branch, appendEntries(text, entries), file?.sha ?? null, `Chapter monsters: add ${rows.map((r) => `${r.chapter}-${r.wave}`).join(', ')}`);

  if (pr) {
    store.markExported(rows.map((r) => r.id), pr);
    await gh.updatePullBody(pr, body(store.byPr(pr), store)).catch(() => {});
    return { count: rows.length, pr, url: (await gh.pull(pr)).html_url, addedTo: true };
  }
  const opened = await gh.openPull(branch, `Chapter monsters from Discord (${new Date(now).toISOString().slice(0, 10)})`, body(rows, store));
  store.set(KEY_PR, String(opened.number));
  store.markExported(rows.map((r) => r.id), opened.number);
  if (e.assignee) await gh.assign(opened.number, e.assignee).catch(() => {});
  return { count: rows.length, pr: opened.number, url: opened.html_url };
}

/** Whether the daily export is due. */
export function exportDue(store: Store, cfg: BotConfig, now = Date.now()): boolean {
  const last = Number(store.get(KEY_LAST)) || 0;
  if (!last) return true;
  return now - last >= cfg.export.every_hours * 3600_000;
}
