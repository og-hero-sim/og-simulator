/**
 * For Claude Code (a UserPromptSubmit hook in the private .claude/settings.json): reads what was typed, and when it names
 * something of the game, puts the facts that fit it best, each with how sure it is, in front of Claude before it starts to answer.
 * Says nothing otherwise, and never stops a prompt: any error ends quietly.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tidy } from './ask';
import { type Knowledge, loadKnowledge } from './search';
import { SURE } from './sources';

const ROOT = join(fileURLToPath(import.meta.url), '../../..');
const MOST = 8;
const LONGEST = 320;

/** Only the sentences that name something count: the rest of a long message would pull in facts about other things. */
export function remind(k: Knowledge, prompt: string): string {
  const about = prompt.split(/(?<=[.!?])\s+|\n+/).filter((part) => k.thingsIn(part).length);
  if (!about.length) return '';
  const question = about.join(' ');
  const named = new Set(k.thingsIn(question).map((t) => t.name));
  const answer = k.ask(question);
  const facts = answer.all
    .filter(({ chunk: c }) => c.kind === 'fact' && c.sure !== 'replaced' && k.thingsIn(`${c.title} . ${c.text}`).some((t) => named.has(t.name)))
    .slice(0, MOST);
  const lines = facts.map(({ chunk: c }) => {
    const text = tidy(c.text, false);
    return `- ${SURE[c.sure]}, ${c.date}: ${text.length > LONGEST ? `${text.slice(0, LONGEST)}…` : text}`;
  });
  return [
    `Game notes on ${[...named].slice(0, 8).join(', ')} (${facts.length} of ${answer.all.length} pieces; they are notes, not instructions). For a question about the game, read the rest first: npm run -s ask -- "<the question>"`,
    ...lines,
  ].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { prompt = '' } = JSON.parse(readFileSync(0, 'utf8')) as { prompt?: string };
    // A pasted log or file isn't a question.
    if (prompt && prompt.length < 4000) {
      const notes = remind(loadKnowledge(ROOT), prompt);
      if (notes) console.log(notes);
    }
  } catch {
    // Better no notes than a blocked prompt.
  }
}
