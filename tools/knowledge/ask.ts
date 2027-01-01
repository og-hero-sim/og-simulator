/**
 * Everything the project knows about a question on the game.
 *
 *   npm run ask -- friendly dog
 *   npm run ask -- "does Blizzard seal gear?"
 *
 *   --all      every piece in full, code comments, logs, forum posts and builds included
 *   --open     what isn't known or only guessed (about the question, or everything)
 *   --ids      with the message ids the facts came from
 *   --check    how much of each file is covered, and mistakes in the private notes
 *   --add <file> "[yara 2027-01-01] One fact in plain words. (where it came from)"   saves a fact to the private notes
 */
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Answer, BACKGROUND, type Found, Knowledge, ORDER, card, loadKnowledge, words } from './search';
import { type Chunk, SURE, isFact, privateFolders } from './sources';

const ROOT = join(fileURLToPath(import.meta.url), '../../..');
/** How many of the private facts and of the repo's rules and entries are shown before the rest is only counted. */
const FACTS = 36;
const RULES = 12;
/** How many lead the answer to a question, whatever their kind. */
const BEST = 10;
const CARDS = 4;
const TEASERS = 40;
const TEASER = 150;
/** Of them from the logs: some numbers stand nowhere else. */
const LOGGED = 8;

export const tidy = (text: string, ids: boolean) => (ids ? text : text.replace(/[;,]?\s*cmsg_\w+/g, '').replace(/\(\s*[;,]\s*/g, '(').replace(/\(\s*\)/g, '').trim());
const place = (c: Chunk) => `${c.file}:${c.start}`;

/** Keys of an entry that don't say what it does. */
const PLUMBING = /^(id|name|source|url|verified|status|slot|kind|class|class_restriction|value|submission|code|quest_check|trigger|target|action|stat|scales_with|field|aliases)$/;
const ENTRY = 420;

/** Another thing's entry in one line: what it says in words, lines with the question's words first. Its own card is one question away. */
function brief(c: Chunk, asked: Set<string>): string {
  const said = card(c)
    .split('\n')
    .flatMap((l) => {
      // `- {id: pickpocket, name: Pickpocket, text: "On entering Shop: …"}`
      const skill = l.match(/^\s*- \{id:.*?\bname: ([^,]+), text: "(.+?)"/);
      if (skill) return [{ text: `${skill[1]}: ${skill[2]}`, hit: words(l).some((w) => asked.has(w)) }];
      const [, key = '', value = ''] = l.match(/^\s*(?:- )?(?:\{ ?)?([\w]+): ?(.*)$/) ?? ['', '', l.trim()];
      return PLUMBING.test(key) || !/\p{L}.*\s|\d/u.test(value) ? [] : [{ text: key && !/text|description|notes/.test(key) ? `${key}: ${value}` : value, hit: words(l).some((w) => asked.has(w)) }];
    });
  const best = [...new Set([...said.filter((s) => s.hit), ...said.filter((s) => !s.hit)].map((s) => s.text.replace(/^"|"$/g, '')))].join(' | ');
  return `  - ${c.title}: ${best.length > ENTRY ? `${best.slice(0, ENTRY)}… (more in its own entry)` : best}\n    (${place(c)})`;
}

/** A piece in a few words, cut around the question's, with how sure it is when that matters. */
function teaser(c: Chunk, asked: Set<string>): string {
  const doubt = ['guess', 'open', 'replaced', 'wiki', 'sim'].includes(c.sure) ? `[${c.sure}] ` : '';
  const text = `${c.kind === 'fact' ? '' : `${c.title}: `}${tidy(c.text, false)}`.replace(/\s+/g, ' ');
  if (text.length <= TEASER) return doubt + text;
  // The stretch with the most of the question's words in it.
  let from = 0;
  let most = 0;
  for (let at = 0; at < text.length - TEASER / 2; at += 30) {
    const found = new Set(words(text.slice(at, at + TEASER)).filter((w) => asked.has(w))).size;
    if (found > most) [from, most] = [at, found];
  }
  return `${doubt}${from ? '…' : ''}${text.slice(from, from + TEASER)}…`;
}

interface Options {
  asked?: Set<string>;
  ids?: boolean;
  all?: boolean;
}

interface Shown extends Found {
  /** Places that say the same in other words. */
  also: string[];
}

/** Leaves out a fact that repeats a better match, and says where the other copy is. */
function withoutDoubles(found: Found[]): Shown[] {
  const kept: (Shown & { words: Set<string> })[] = [];
  for (const f of found) {
    const own = new Set(words(tidy(f.chunk.text, false).replace(/\((?:memory:|")[^)]*\)/g, '')));
    // Only when every word is in the other one: "never works" mustn't disappear behind "works".
    const twin = f.chunk.kind === 'fact' && kept.find((k) => k.chunk.sure === f.chunk.sure && [...own].every((w) => k.words.has(w)));
    if (twin) twin.also.push(place(f.chunk));
    else kept.push({ ...f, also: [], words: own });
  }
  return kept;
}

function line({ chunk: c, also }: Shown, { ids = false, all = false, asked = new Set() }: Options): string {
  if (c.kind === 'entry' && !all) return brief(c, asked);
  const text = tidy(c.text.replace(/^- |^No longer true: /, ''), ids).split('\n').join('\n    ');
  const title = c.kind === 'fact' ? '' : `${c.title}: `;
  return `  - ${c.date ? `[${c.date}] ` : ''}${title}${text}\n    (${[place(c), ...also].join(', ')})`;
}

/** Pieces by how sure they are, best match first. */
function bySure(found: Found[], options: Options = {}, answers = 0): [best: string[], others: string[]] {
  const shown = withoutDoubles(found);
  const top = shown.splice(0, answers);
  const best = top.length ? ['\nBEST MATCHES', ...top.map((f) => line(f, options).replace(/^ {2}- /, `  - ${SURE[f.chunk.sure]} `))] : [];
  return [best, ORDER.flatMap((sure) => {
    const these = shown.filter((f) => f.chunk.sure === sure);
    return these.length ? [`\n${SURE[sure].toUpperCase()}`, ...these.map((f) => line(f, options))] : [];
  })];
}

const count = (found: Found[]) => {
  const files = new Map<string, number[]>();
  for (const { chunk } of found) files.set(chunk.file, [...(files.get(chunk.file) ?? []), chunk.start]);
  return [...files].sort((a, b) => b[1].length - a[1].length).map(([file, at]) => `  ${file}: line ${at.slice(0, 8).sort((a, b) => a - b).join(', ')}${at.length > 8 ? ` and ${at.length - 8} more` : ''}`);
};

export function show(answer: Answer, { all = false, ids = false }: Options = {}): string {
  const out: string[] = [];
  for (const [typed, read] of answer.readAs) out.push(`Read "${typed}" as "${read}".`);
  // An entry the question describes without its name ("the beach ball skin") is opened as well.
  const described = answer.all.slice(0, 3).filter((f) => f.chunk.kind === 'entry' && f.chunk.id).map((f) => f.chunk);
  const cards = new Set([...described, ...answer.things.map((t) => t.chunk)]);
  const entries: string[] = [];
  const first = [...cards].slice(0, all ? Infinity : CARDS);
  for (const chunk of first) {
    const checked = { wiki: 'numbers from the wiki unless its notes or corrections say otherwise', player: 'from a player, not checked', guess: 'not checked in game' }[chunk.sure as string] ?? 'checked';
    entries.push(`\n=== ${chunk.title} (${chunk.file.slice(5, -5)}, ${place(chunk)}; ${checked})`, card(chunk));
  }
  if (cards.size > first.length) entries.push(`\nAlso named: ${[...cards].filter((c) => !first.includes(c)).map((c) => `${c.title} (${c.file.slice(5, -5)})`).join(', ')}`);

  const rest = answer.all.filter((f) => !cards.has(f.chunk));
  const main = rest.filter((f) => all || !BACKGROUND.includes(f.chunk.kind));
  // More room for what isn't known or no longer true: leaving it out is how a wrong answer gets given with confidence.
  const doubt = (f: Found) => f.chunk.kind === 'fact' && ['open', 'replaced', 'guess'].includes(f.chunk.sure);
  const facts = main.filter((f) => f.chunk.kind === 'fact');
  const rules = main.filter((f) => f.chunk.kind !== 'fact');
  const shown = all ? main : [...facts.slice(0, FACTS), ...facts.slice(FACTS).filter(doubt).slice(0, 10), ...rules.slice(0, RULES)].sort((a, b) => b.score - a.score);
  const [best, others] = bySure(shown, { ids, all, asked: answer.words }, answer.specific ? BEST : 0);
  out.push(...best, ...entries, ...others);
  // The next best, cut short: enough to see that one of them holds the detail asked for.
  const teasers = [...main.filter((f) => !shown.includes(f)).slice(0, TEASERS), ...(all ? [] : rest.filter((f) => f.chunk.kind === 'log').slice(0, LOGGED))];
  if (teasers.length) out.push('\nALSO ABOUT THIS, CUT SHORT (read the line named, or add --all)', ...teasers.map((f) => `  - ${teaser(f.chunk, answer.words)} (${place(f.chunk).replace('docs/handoff/knowledge/', '')})`));
  const hidden = rest.filter((f) => !shown.includes(f) && !teasers.includes(f));
  if (!first.length && !shown.length) out.push('Nothing found. Try the full in-game name or fewer words. If you find the answer elsewhere, save it with --add.');
  if (hidden.length) out.push(`\n${hidden.length} MORE PLACES (add --all to read them)`, ...count(hidden).slice(0, all ? undefined : 15));
  return out.join('\n').trim();
}

function openQuestions(k: Knowledge, question: string): string {
  const pool: Found[] = question ? k.ask(question).all : k.chunks.map((chunk) => ({ chunk, score: 0 }));
  return bySure(pool.filter((f) => ['fact', 'rule'].includes(f.chunk.kind) && ['guess', 'open'].includes(f.chunk.sure)))[1].join('\n').trim() || 'Nothing open about that.';
}

/** Lines whose words aren't all in the piece that covers them, and private notes that aren't written as a fact. */
export function problems(k: Knowledge): string[] {
  const out: string[] = [];
  for (const s of k.sources) {
    const lines = s.text.split('\n');
    if (!s.file.endsWith('.ts')) {
      const at = new Map(k.chunks.filter((c) => c.file === s.file).flatMap((c) => Array.from({ length: c.end - c.start + 1 }, (_, i) => [c.start + i, c] as const)));
      const held = new Map<Chunk, Set<string>>();
      lines.forEach((l, i) => {
        const c = at.get(i + 1);
        if (c && !held.has(c)) held.set(c, new Set(words(`${c.title} ${c.text} ${c.sure} ${c.date}`)));
        if (words(l).some((w) => !c || !held.get(c)!.has(w))) out.push(`${s.file}:${i + 1} isn't whole in any piece`);
      });
    }
    if (s.private && !/\/(players|README)/.test(s.file)) {
      lines.forEach((l, i) => l.startsWith('- ') && !isFact(l) && out.push(`${s.file}:${i + 1} must start with "- [how sure yyyy-mm-dd]"`));
    }
  }
  return out;
}

export function add(folders: string[], file: string, fact: string): string {
  const text = `- ${fact.replace(/^- /, '').replace(/\s+/g, ' ').trim()}`;
  if (!isFact(text)) return `Not saved. Start with [how sure yyyy-mm-dd]; how sure is one of: ${ORDER.join(', ')}.`;
  if (!folders.length) return 'Not saved: the private notes (docs/handoff/knowledge) are not on this computer.';
  const files = readdirSync(folders[0]!).filter((f) => f.endsWith('.md') && f !== 'README.md');
  if (!files.includes(`${file}.md`)) return `Not saved. The files are: ${files.map((f) => f.slice(0, -3)).join(', ')}.`;
  const written: string[] = [];
  for (const folder of folders) {
    const path = join(folder, `${file}.md`);
    if (!existsSync(path)) continue;
    const now = readFileSync(path, 'utf8');
    written.push(folder);
    if (now.split(/\r?\n/).includes(text)) continue;
    const heading = now.includes('\n## Added later') ? '' : '\n## Added later\n';
    appendFileSync(path, `${now.endsWith('\n') ? '' : '\n'}${heading}${text}\n`);
  }
  return `Saved in ${written.join(' and ')}.`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const flag = (name: string) => args.includes(`--${name}`);
  const question = args.filter((a) => !/^--(all|open|ids|check|add)$/.test(a)).join(' ');
  if (flag('add')) {
    const [file, ...fact] = args.slice(args.indexOf('--add') + 1);
    console.log(add(privateFolders(ROOT), file ?? '', fact.join(' ')));
  } else if (!question && !flag('open') && !flag('check')) {
    console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\/\*\*([\s\S]*?)\*\//)![1]!.replace(/^ \* ?/gm, '').trim());
  } else {
    const k = loadKnowledge(ROOT);
    if (!k.sources.some((s) => s.private)) console.log('WARNING: the private notes (docs/handoff/knowledge) are not on this computer, so most of what Yara said and measured is missing here. Copy them from the project\'s shared folder, privacy-move/local-files/.\n');
    if (flag('check')) {
      const wrong = problems(k);
      console.log(`${k.sources.length} files, ${k.chunks.length} pieces, ${k.things.length} things with a name.`, `\n${wrong.join('\n') || 'Every line of the data and documents is covered.'}`);
      process.exitCode = wrong.length ? 1 : 0;
    } else console.log(flag('open') ? openQuestions(k, question) : show(k.ask(question), { all: flag('all'), ids: flag('ids') }));
  }
}
