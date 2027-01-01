/**
 * Everything the project knows about the game, cut into findable pieces ("chunks").
 *
 * Nothing is summed up or copied into a second database: every file is read fresh each time, and each line of the data and
 * documents belongs to exactly one chunk (tests/knowledge checks that), so a detail can't be lost or go stale. From code it
 * takes the comments that say where a rule comes from, and the names of the tests.
 * Public sources are in this repo. Private notes are in docs/handoff/knowledge/ (git-ignored) or the project's shared folder.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** How sure a piece is, surest first. The private notes write the tag themselves: `- [yara 2026-12-31] text (source)`. */
export const SURE = {
  seen: 'Seen in game',
  yara: 'Yara says',
  measured: 'Measured in recordings',
  official: "The game's own patch notes",
  rule: 'How the simulator does it',
  wiki: 'From a wiki, not checked in game',
  sim: 'Simulator results (true for the rules of that day)',
  player: 'Players say',
  guess: 'Guessed or assumed',
  open: 'Not known yet',
  replaced: 'No longer true',
} as const;
export type Sure = keyof typeof SURE;

/** entry: one thing in data/. rule: a setting. fact: a private note. doc, code (comments and test names), log, forum, build: where it stands. */
export type Kind = 'entry' | 'rule' | 'fact' | 'doc' | 'code' | 'log' | 'forum' | 'build';

export interface Chunk {
  file: string;
  /** First and last line, counted from 1. */
  start: number;
  end: number;
  kind: Kind;
  sure: Sure;
  date: string;
  /** Headings it stands under, or the entry's name. */
  title: string;
  text: string;
  /** Entry id in data/<category>.yaml. */
  id?: string;
  private: boolean;
  /** Only a heading: its words already count for what stands under it. */
  heading?: boolean;
}

export interface SourceText {
  file: string;
  text: string;
  private: boolean;
}

const PRIVATE_IN_REPO = 'docs/handoff/knowledge';
const SHARED = '/mnt/project-files/privacy-move/local-files/docs/handoff/knowledge';
/** Lists of whole builds: an item's name in one says little, so they only count as "used in". */
const BUILDS = ['data/arena_builds.yaml', 'data/real_builds.yaml', 'data/strong_builds.yaml', 'data/placement_table.yaml', 'bot/ladder-builds.yaml'];
const LOGS = ['data/SOURCES.md', 'docs/data-history.md', 'docs/wiki-data/', 'docs/pet-template.md'];
/** Made from data/config.yaml, which is read itself. */
const GENERATED = { start: '<!-- rules table: made by npm run docs-rules -->', end: '<!-- end of rules table -->' };

/** The folders with the private notes: the shared folder holds the newest copy, the one in the project folder is for the owner's computer. */
export function privateFolders(root: string): string[] {
  return [process.env.GAME_NOTES ?? SHARED, join(root, PRIVATE_IN_REPO)].filter((d) => existsSync(d));
}

function walk(dir: string, keep: (path: string) => boolean): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return walk(full, keep);
      return keep(full) ? [full] : [];
    });
}

const read = (path: string) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n');

export function readSources(root: string, { withPrivate = true } = {}): SourceText[] {
  const files = [
    ...walk(join(root, 'data'), (p) => /data[\\/][^\\/]+\.(ya?ml|md)$/.test(p)),
    join(root, 'bot/ladder-builds.yaml'),
    join(root, 'SPEC.md'),
    ...walk(join(root, 'docs'), (p) => p.endsWith('.md') && !/[\\/]handoff[\\/]/.test(p)),
    ...walk(join(root, 'src/engine'), (p) => p.endsWith('.ts')),
    ...walk(join(root, 'tests/engine'), (p) => p.endsWith('.ts')),
    ...walk(join(root, 'tests/data'), (p) => p.endsWith('.ts')),
  ].filter((p) => existsSync(p));
  const out: SourceText[] = files.map((p) => ({ file: relative(root, p).split(sep).join('/'), text: read(p), private: false }));
  const notes = withPrivate ? privateFolders(root)[0] : undefined;
  if (notes) {
    for (const p of walk(notes, (f) => f.endsWith('.md'))) {
      out.push({ file: `${PRIVATE_IN_REPO}/${relative(notes, p).split(sep).join('/')}`, text: read(p), private: true });
    }
  }
  return out;
}

const lastDate = (text: string) => (text.match(/20\d\d-\d\d-\d\d/g) ?? []).sort().at(-1) ?? '';

function sureOfDoc(text: string): Sure {
  if (/\[you\b|\[owner|\((user|owner|Yara)[ ,)]|\buser confirmed|\bin game 20/i.test(text)) return 'yara';
  if (/\[UNVERIFIED\]|\[config|\[reading\]|\bassum|\bguess|not measured|unconfirmed/i.test(text)) return 'guess';
  if (/\bmeasured\b/i.test(text)) return 'measured';
  return 'rule';
}

/** By the entry's own `source` and `verified`. */
function sureOfEntry(text: string): Sure {
  if (!/^ {2}verified: false/m.test(text)) return 'seen';
  const source = text.match(/^ {2}source: (\w+)/m)?.[1];
  return source === 'wiki' ? 'wiki' : source === 'discord_submission' ? 'player' : 'guess';
}

type Cut = { start: number; title: string; id?: string };

/** One chunk per list entry, or per setting of at most two levels. Comments belong to what follows them. */
function yamlCuts(lines: string[]): Cut[] {
  const isList = lines.some((l) => l.startsWith('- '));
  const isStart = (l: string) => (isList ? l.startsWith('- ') : /^ {0,2}(- |['"]?[\w ]+['"]?:)/.test(l));
  const cuts: Cut[] = [];
  let parent = '';
  lines.forEach((line, i) => {
    if (!isStart(line)) return;
    let start = i;
    while (start > 0 && /^\s*#/.test(lines[start - 1]!)) start--;
    const key = line.match(/^ {0,2}['"]?([\w ]+)['"]?:/)?.[1];
    if (!isList && key && !line.startsWith(' ')) parent = key;
    const id = line.match(/^ {0,2}- (?:\{ ?)?id: ([\w-]+)/)?.[1];
    const entry = lines.slice(i, i + 4).join('\n').match(/\bname: (?:"([^"]+)"|'([^']+)'|([^,}\n]+))/);
    const name = (entry?.[1] ?? entry?.[2] ?? entry?.[3])?.trim();
    const title = key && !isList ? (line.startsWith(' ') ? `${parent}.${key}` : key) : (name ?? id ?? line.trim().slice(0, 60));
    cuts.push({ start: Math.max(start, (cuts.at(-1)?.start ?? -1) + 1), title, id });
  });
  return cuts;
}

/** One chunk per paragraph, top-level bullet (with what hangs under it), table row or code block, titled with its headings. */
function markdownCuts(lines: string[]): (Cut & { heading?: boolean })[] {
  const cuts: (Cut & { heading?: boolean })[] = [];
  const stack: string[] = [];
  let fence = false;
  let header = '';
  let open = false;
  lines.forEach((line, i) => {
    const title = () => stack.filter(Boolean).join(' › ');
    if (/^\s*```/.test(line)) {
      if (!fence && !open) cuts.push({ start: i, title: title() });
      fence = !fence;
      open = fence;
      return;
    }
    if (fence) return;
    const h = line.match(/^(#{1,6}) (.+)/);
    if (h) {
      stack.length = h[1]!.length - 1;
      stack[h[1]!.length - 1] = h[2]!.replace(/[*`]|\[([^\]]+)\]\([^)]*\)/g, '$1');
      cuts.push({ start: i, title: title(), heading: true });
      open = false;
      header = '';
    } else if (!line.trim()) {
      open = false;
      if (!lines[i + 1]?.startsWith('|')) header = '';
    } else if (line.startsWith('|')) {
      if (!header) header = line;
      cuts.push({ start: i, title: title() });
      open = false;
    } else if (/^(- |\* |\d+\. )/.test(line)) {
      cuts.push({ start: i, title: title() });
      open = true;
    } else if (!open && !/^\s/.test(line)) {
      cuts.push({ start: i, title: title() });
      open = true;
    }
  });
  return cuts;
}

/** Puts a table row's column names in front of its cells, so that it can be read on its own. */
function readableRow(lines: string[], row: number): string {
  let top = row;
  while (lines[top - 1]?.startsWith('|')) top--;
  const cells = (l: string) => l.split('|').slice(1, -1).map((c) => c.trim());
  if (row <= top + 1) return lines[row]!;
  const names = cells(lines[top]!);
  return cells(lines[row]!).map((c, i) => (i && names[i] && c ? `${names[i]}: ${c}` : c)).filter(Boolean).join(' | ');
}

const KNOWS = /\b(user|owner|yara|wiki|in[- ]game|measured|confirmed|card|unverified|assum\w*|guess\w*|recording)\b/i;

/** Comments in the code that say where a rule comes from, and the names of the tests (each says what must happen). */
function codeChunks({ file, text, private: p }: SourceText): Chunk[] {
  const lines = text.split('\n');
  const out: Chunk[] = [];
  const add = (start: number, end: number, body: string, sure: Sure) => {
    const code = lines.slice(end, end + 3).find((l) => /\w/.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l)) ?? '';
    out.push({ file, start: start + 1, end: end + 1, kind: 'code', sure, date: lastDate(body), title: file.startsWith('tests/') ? 'Tested' : code.trim().slice(0, 80), text: body, private: p });
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const test = file.startsWith('tests/') && line.match(/\b(?:it|test)(?:\.each\([^)]*\))?\(\s*(['"`])(.+?)\1\s*,/);
    if (test) add(i, i, test[2]!, 'rule');
    let end = i;
    if (/^\s*\/\*/.test(line)) while (end < lines.length - 1 && !lines[end]!.includes('*/')) end++;
    else if (/^\s*\/\//.test(line)) while (/^\s*\/\//.test(lines[end + 1] ?? '')) end++;
    else if (!/\s\/\/ /.test(line)) continue;
    const body = lines
      .slice(i, end + 1)
      .map((l) => (/^\s*(\/\/|\/?\*)/.test(l) ? l.replace(/^\s*(\/\*\*?|\*\/|\*|\/\/)\s?/, '').replace(/\*\/\s*$/, '') : l.trim()))
      .join(' ')
      .trim();
    if (KNOWS.test(body)) add(i, end, body, sureOfDoc(body));
    i = end;
  }
  return out;
}

const FACT = /^- \[(\w+) (20\d\d-\d\d-\d\d)\] ([\s\S]+)$/;
export const isFact = (line: string) => {
  const [, tag, date] = line.match(FACT) ?? [];
  return Object.hasOwn(SURE, tag ?? '') && !Number.isNaN(Date.parse(date!));
};

export function chunksOf(source: SourceText): Chunk[] {
  const { file, text } = source;
  if (file.endsWith('.ts')) return codeChunks(source);
  const lines = text.split('\n');
  const yaml = /\.ya?ml$/.test(file);
  const cuts: (Cut & { heading?: boolean })[] = yaml ? yamlCuts(lines) : markdownCuts(lines);
  if (!cuts.length || cuts[0]!.start > 0) cuts.unshift({ start: 0, title: file });
  const madeFrom = text.includes(GENERATED.start) ? [GENERATED.start, GENERATED.end].map((m) => text.slice(0, text.indexOf(m)).split('\n').length - 1) : [];
  return cuts.map((cut, i) => {
    let last = (cuts[i + 1]?.start ?? lines.length) - 1;
    while (last > cut.start && !lines[last]!.trim()) last--;
    const body = lines.slice(cut.start, last + 1).join('\n');
    const fact = source.private && isFact(body) ? body.match(FACT) : null;
    const base = { file, start: cut.start + 1, end: last + 1, title: cut.title, id: cut.id, private: source.private, date: lastDate(body), heading: cut.heading };
    if (fact) return { ...base, kind: 'fact', sure: fact[1] as Sure, date: fact[2]!, text: fact[3]! };
    if (BUILDS.includes(file)) return { ...base, kind: 'build', sure: 'rule', text: body };
    // A list's name on a line of its own, or the lines on top of a note.
    if ((yaml && /^\s*(?:#[^\n]*\n\s*)*[\w ]+:\s*(?:#.*)?$/.test(body)) || body.startsWith('---')) base.heading = true;
    if (yaml && !cut.id) return { ...base, kind: 'rule', sure: sureOfDoc(body), text: body };
    if (yaml) return { ...base, kind: 'entry', sure: sureOfEntry(body), text: body };
    const row = lines[cut.start]!.startsWith('|') ? readableRow(lines, cut.start) : body;
    const generated = madeFrom.length > 0 && cut.start > madeFrom[0]! && cut.start < madeFrom[1]!;
    const kind: Kind = generated || LOGS.some((l) => file.startsWith(l)) ? 'log' : source.private && file.includes('/players/') ? 'forum' : 'doc';
    return { ...base, kind, sure: kind === 'forum' ? 'player' : file.startsWith('docs/wiki-data/') ? 'wiki' : sureOfDoc(body), text: row };
  });
}
