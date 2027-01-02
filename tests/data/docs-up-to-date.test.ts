/**
 * The documents and the app's own help texts say what the code does (Yara, 2026-12-24: "make sure they are always
 * updated when we have a significant change"). When one of these fails, the document is what's out of date:
 * correct what it says, don't loosen the test.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { SAVE_VERSION } from '../../src/engine/saves/files';
import { RULES_END, RULES_START, rulesTable } from '../../tools/docs-rules';

const ROOT = join(__dirname, '../..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8').replaceAll('\r\n', '\n');

const PUBLIC_DOCS = ['SPEC.md', 'README.md', 'docs/combat-mechanics.md', 'docs/item-readings.md', 'docs/monster-code.md', 'docs/wiki-data/README.md', 'bot/README.md'];
/** Not in the repository: only checked where they exist (the owner's PC and working copies). */
const PRIVATE_DOCS = ['CLAUDE.md', 'docs/handoff/engine-ui.md', 'docs/handoff/data.md'].filter((p) => existsSync(join(ROOT, p)));
const DOCS = [...PUBLIC_DOCS, ...PRIVATE_DOCS];
const HELP_TEXTS = ['src/ui/components/Tour.tsx', 'src/ui/components/Landing.tsx'];

const spec = read('SPEC.md');
const combat = read('docs/combat-mechanics.md');
const config = parse(read('data/config.yaml'));

/** Rules and controls that are gone. Add a line when one is dropped or renamed. */
const RETIRED: { what: string; pattern: RegExp }[] = [
  { what: 'chapter Berserk starts when the clock shows 10, 20 s in (2027-01-01)', pattern: /berserk from 10 ?s|Starts at \*\*10s\*\* on the fight/i },
  { what: 'a click on a ladder build opens it in full (2027-01-01)', pattern: /clicking one shows what it wins against each of the others/i },
  { what: "a Sealed weapon's skill stops charging (2027-01-01)", pattern: /seal_stops_gear_skills|skill keeps charging/i },
  { what: 'Crit Rate has no cap (2026-10-22, 2026-12-14)', pattern: /cap(s|ped) at \*{0,2}100%|up to \+200%/i },
  { what: 'gear goes in the bag by itself (2026-12-12)', pattern: /press Place\b/ },
  { what: 'the Item details button is the Item box now', pattern: /<b>Item details<\/b>|\*\*Item details\*\*/ },
  { what: 'pets have a power switch, not a tick box', pattern: /tick "active"/i },
  { what: 'game data is one file per category (2026-11-07)', pattern: /data\/(<\w+>|\w+)\/(manual|wiki)\// },
  { what: 'the build phases are finished', pattern: /one phase from SPEC/i },
  { what: 'the Arena is built', pattern: /Arena[^.|\n]*(isn't simulated yet|come later)/ },
  { what: 'the top bar moved into the sidebar (2026-12-24)', pattern: /Export account\W{0,8}\(top\s+right\)|top bar can be hidden/i },
];

describe('documents match the code', () => {
  it('the rules table in combat-mechanics.md is the current config', () => {
    const table = combat.slice(combat.indexOf(RULES_START) + RULES_START.length, combat.indexOf(RULES_END)).trim();
    expect(table, 'A rule in data/config.yaml changed. Correct the text about it in docs/combat-mechanics.md and SPEC.md, then run: npm run docs-rules').toBe(rulesTable(read('data/config.yaml')));
  });

  it('the main numbers in the text are the current ones', () => {
    const s = (n: number) => n.toFixed(2);
    expect(spec).toContain(`The current saved-file version is ${SAVE_VERSION}**`);
    expect(spec).toContain(`At **${s(config.berserk.start_seconds)} s** on the battle timer (**${s(config.modes.arena.berserk_start_seconds)} s in the Arena**`);
    expect(combat).toContain(`Starts at **${config.berserk.start_seconds}s** on the fight's clock, and at **${config.modes.arena.berserk_start_seconds}s in the Arena**`);
    expect(spec).toContain(`**ticks of ${config.timing.tick_seconds} s**`);
    expect(combat).toContain(`**ticks of ${config.timing.tick_seconds}s**`);
    expect(combat).toContain(`the hit queue, ${config.timing.hit_queue_seconds}s apart**`);
    expect(spec).toContain(`**${config.chapters.count} chapters**`);
    expect(spec).toContain(`×${config.pvp.hp_block_multiplier}`);
    expect(combat).toContain(`**×${config.pvp.hp_block_multiplier}**`);
    if (config.combat.crit_rate_cap_pct === null) for (const doc of [spec, combat]) expect(doc).toContain('**Crit Rate has no cap');
  });

  it('SPEC.md and combat-mechanics.md name every battle mode', () => {
    const names: Record<string, string> = { stage: 'Stage', gauntlet: 'Gauntlet', boss_rush: 'Boss Rush', arena: 'Arena', raid: 'Raid', sandbox: 'Sandbox', target_dummy: 'Target dummy', endless_tower: 'Endless Tower', double_up: 'Double Up' };
    for (const mode of Object.keys(config.modes)) {
      expect(names[mode], `new mode "${mode}": add its name here and describe it in SPEC.md §7.5 and docs/combat-mechanics.md §13`).toBeDefined();
      for (const doc of [spec, combat]) expect(doc).toContain(`**${names[mode]}**`);
    }
  });

  it("SPEC.md's folder tree has every data file and engine folder", () => {
    const tree = spec.slice(spec.indexOf('\nsrc/engine/\n'), spec.indexOf('\n## 4'));
    const missing = [
      ...readdirSync(join(ROOT, 'data')).filter((f) => f.endsWith('.yaml')).map((f) => f.replace('.yaml', '')),
      ...readdirSync(join(ROOT, 'src/engine')).filter((f) => statSync(join(ROOT, 'src/engine', f)).isDirectory()).map((f) => `${f}/`),
    ].filter((name) => !tree.includes(name));
    expect(missing).toEqual([]);
  });

  it.each(DOCS)('%s only names files that exist', (path) => {
    const named = [...read(path).matchAll(/`((?:data|src|tools|tests|docs|bot|rust)\/[\w./-]+)`/g)].map((m) => m[1]!);
    expect([...new Set(named)].filter((p) => !existsSync(join(ROOT, p)) && !p.startsWith('docs/handoff'))).toEqual([]);
  });

  it.each(DOCS)('%s only names commands that exist', (path) => {
    const scripts = new Set(['package.json', 'bot/package.json'].flatMap((f) => Object.keys(JSON.parse(read(f)).scripts)));
    const named = [...read(path).matchAll(/npm run ([\w:-]+)/g)].map((m) => m[1]!);
    expect(named.filter((n) => !scripts.has(n))).toEqual([]);
  });

  it.each([...DOCS, ...HELP_TEXTS])('%s has no dropped rule or control', (path) => {
    const text = read(path);
    expect(RETIRED.filter(({ pattern }) => pattern.test(text)).map(({ what, pattern }) => `${what}: "${pattern.exec(text)![0]}"`)).toEqual([]);
  });
});

describe('what players read matches the battle', () => {
  type Status = { id: string; description: string; chance_pct?: number; interval_s?: number; amount_per_stack?: { ratio: number } };
  const statuses = (parse(read('data/statuses.yaml')) as Status[]).filter((s) => s.amount_per_stack);

  it.each(statuses)("$id's tooltip has the number the battle uses", (s) => {
    expect(s.description).toContain(`${s.amount_per_stack!.ratio}x `);
    if (s.chance_pct) expect(s.description).toContain(`${s.chance_pct}%`);
    if (s.interval_s) expect(s.description).toContain(`${s.interval_s}s`);
  });
});
