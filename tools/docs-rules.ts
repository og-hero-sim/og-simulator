/**
 * The rules table at the end of docs/combat-mechanics.md, made from data/config.yaml.
 *
 *   npm run docs-rules
 *
 * tests/data/docs-up-to-date.test.ts fails when the table and the config differ, so a changed rule can't be
 * merged without opening the document that explains it. Fix the text about the rule first, then run this.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

export const RULES_START = '<!-- rules table: made by npm run docs-rules -->';
export const RULES_END = '<!-- end of rules table -->';

/** The config sections that decide how a battle runs. */
const SECTIONS = ['timing', 'combat', 'multi_fight', 'pvp', 'berserk', 'modes', 'chapters', 'endless_tower', 'double_up', 'dual_hero'];

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function rows(value: unknown, path: string): string[] {
  if (isPlainObject(value)) return Object.entries(value).flatMap(([k, v]) => rows(v, `${path}.${k}`));
  return [`| \`${path}\` | ${value === null ? 'none' : `\`${JSON.stringify(value).replaceAll('"', '')}\``} |`];
}

export function rulesTable(configYaml: string): string {
  const config = parse(configYaml) as Record<string, unknown>;
  return ['| Setting | Value |', '|---|---|', ...SECTIONS.flatMap((s) => rows(config[s], s))].join('\n');
}

const DOC = 'docs/combat-mechanics.md';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const doc = readFileSync(DOC, 'utf8');
  const start = doc.indexOf(RULES_START);
  const end = doc.indexOf(RULES_END);
  if (start < 0 || end < 0) throw new Error(`${DOC} has lost its rules table markers.`);
  const eol = doc.includes('\r\n') ? '\r\n' : '\n';
  const table = rulesTable(readFileSync('data/config.yaml', 'utf8')).replaceAll('\n', eol);
  writeFileSync(DOC, doc.slice(0, start + RULES_START.length) + eol + eol + table + eol + eol + doc.slice(end));
  console.log(`Updated the rules table in ${DOC}. Check that the text above it says the same.`);
}
