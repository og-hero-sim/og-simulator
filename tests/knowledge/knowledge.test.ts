import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { add, problems, show } from '../../tools/knowledge/ask';
import { remind } from '../../tools/knowledge/hook';
import { Knowledge, loadKnowledge } from '../../tools/knowledge/search';
import { chunksOf, isFact, privateFolders } from '../../tools/knowledge/sources';

const ROOT = join(import.meta.dirname, '../..');
const open = loadKnowledge(ROOT, { withPrivate: false });
const names = (question: string, k = open) => k.ask(question).things.map((t) => t.name);

describe('saving a new fact (--add)', () => {
  it('writes it once to every copy, and refuses one without how sure and when', () => {
    const copies = [mkdtempSync(join(tmpdir(), 'notes-')), mkdtempSync(join(tmpdir(), 'notes-'))];
    try {
      for (const c of copies) writeFileSync(join(c, 'gear.md'), '# Gear\n- [yara 2026-12-31] Broom gives Block and more.\n');
      expect(add(copies, 'gear', 'Broom gives Block')).toMatch(/^Not saved/);
      expect(add(copies, 'geer', '[yara 2026-12-31] Broom gives Block')).toMatch(/^Not saved. The files are: gear/);
      for (let twice = 0; twice < 2; twice++) expect(add(copies, 'gear', '[yara 2026-12-31] Broom gives Block')).toMatch(/^Saved/);
      for (const c of copies) expect(readFileSync(join(c, 'gear.md'), 'utf8').match(/Broom gives Block$/gm)).toHaveLength(1);
    } finally {
      for (const c of copies) rmSync(c, { recursive: true });
    }
  });
});

describe('the game lookup (npm run ask)', () => {
  it('has every word of every line of the data and documents in some piece', () => {
    expect(problems(open)).toEqual([]);
    const cut = loadKnowledge(ROOT, { withPrivate: false });
    cut.chunks.find((c) => c.id === 'broom')!.text = '- id: broom';
    expect(problems(cut)).not.toEqual([]);
  });

  it('finds every named thing in data/ by its full name', () => {
    const lost = open.things.filter((t) => !names(t.name).includes(t.name)).map((t) => `${t.category}/${t.id}`);
    expect(lost).toEqual([]);
  });

  it.each([
    ['what does pf do', 'Primal Flame'],
    ['friendli dog damage', 'Friendly Dog'],
    ['how long does IF stun', 'Transformation Magic: Instant Freeze'],
    ['does drizzle stack', 'Transformation Magic: Drizzle'],
    ['rebecca skin quest', 'Red Sun Rebecca'],
    ['eternal red moon', 'Eternal Red Moon Rose'],
    ["how much does fiend's heart hit for", 'Sealed Manticore'],
  ])('"%s" is about %s', (question, name) => {
    expect(names(question)).toContain(name);
  });

  it('does not take a plain "if" for Instant Freeze', () => {
    expect(names('what happens if time runs out')).toEqual([]);
  });

  it('leads with the answer and shows the whole entry', () => {
    const out = show(open.ask('when does berserk start in the arena'));
    expect(out.slice(0, 2500)).toMatch(/15 ?s/);
    expect(show(open.ask('broom'))).toContain('0.05x');
  });

  it('gives both halves of a question their own answer', () => {
    const out = show(open.ask('do pets work in raids and when does the arena go berserk'));
    const best = out.slice(0, out.indexOf('\n\n', 20));
    expect(best).toMatch(/15 ?s/);
    expect(best).toMatch(/\bpets?\b/i);
  });

  it('says so when it finds nothing', () => {
    expect(show(open.ask('zzqx'))).toMatch(/^Nothing found/);
  });

  const notes = (text: string) => new Knowledge([{ file: 'docs/handoff/knowledge/a.md', text, private: true }, { file: 'data/items.yaml', text: '- id: broom\n  name: Broom\n', private: false }]);

  it('keeps how sure a note is, and never leads with one that is no longer true', () => {
    const k = notes('# A\n- [replaced 2026-12-30] No longer true: Broom gives 0.20x Block.\n- [measured 2026-12-31] Broom gives 0.05x Block.\n');
    const out = show(k.ask('how much block does broom give'));
    expect(out).toContain('Measured in recordings [2026-12-31] Broom gives 0.05x Block.');
    expect(out.indexOf('0.05x')).toBeLessThan(out.indexOf('0.20x'));
    expect(out).toContain('No longer true [2026-12-30]');
  });

  it('folds a note only when every word of it is in the other one', () => {
    const k = notes('- [yara 2026-12-31] Broom works in raids with every hero.\n- [yara 2026-12-31] Broom never works in raids with every hero.\n- [yara 2026-12-31] With every hero Broom works in raids.\n');
    const out = show(k.ask('broom raids'));
    expect(out).toContain('Broom never works');
    expect(out.match(/Broom works/g)).toHaveLength(1);
    expect(out).toMatch(/a\.md:\d, docs\/handoff\/knowledge\/a\.md:\d/);
  });

  it('reads nicknames from the notes', () => {
    expect(names('sweepy block', notes('- [yara 2026-12-12] Nickname: Broom = "Sweepy", "Brm".\n'))).toEqual(['Broom']);
  });

  it('wants every note to say how sure it is and when', () => {
    expect(isFact('- [yara 2026-12-31] Repeats can repeat.')).toBe(true);
    expect(isFact('- [sure 2026-12-31] Repeats can repeat.')).toBe(false);
    expect(isFact('- [yara 2026-13-45] Repeats can repeat.')).toBe(false);
    expect(problems(notes('- Repeats can repeat.\n'))).toHaveLength(1);
  });

  it('cuts a table row so that it can be read on its own', () => {
    const [, , row] = chunksOf({ file: 'docs/x.md', text: '| Mode | Time |\n|---|---|\n| Raid | 15 s |\n', private: false });
    expect(row!.text).toBe('Raid | Time: 15 s');
  });
});

// Real questions with what the answer must contain. They are private, like the notes they come from.
const questions = privateFolders(ROOT).map((f) => join(f, 'questions.yaml')).find((f) => existsSync(f));
describe.skipIf(!questions)('the real questions', () => {
  const list = questions ? (parse(readFileSync(questions, 'utf8')) as { q: string; expect: string[] }[]) : [];
  const k = questions ? loadKnowledge(ROOT) : open;
  it('has notes that are all written as facts', () => {
    expect(problems(k)).toEqual([]);
  });
  it('shows every detail asked for', () => {
    const missed = list.flatMap(({ q, expect: details }) => {
      const out = show(k.ask(q));
      return details.filter((d) => !new RegExp(d, 'i').test(out)).map((d) => `${q}: ${d}`);
    });
    expect(missed).toEqual([]);
  }, 60_000);
});

describe('the facts shown before an answer (hook.ts)', () => {
  const notes = new Knowledge([
    ...open.sources.filter((s) => s.file === 'data/items.yaml'),
    { file: 'docs/handoff/knowledge/gear.md', private: true, text: '# Gear\n- [replaced 2026-12-12] No longer true: Broom gives 0.20x Block.\n- [measured 2026-12-31] Broom gives 0.05x Block. (cmsg_abc123)\n- [yara 2026-12-30] Mithril Shield starts the fight with added text before any message is loaded.\n' },
  ]);
  const said = (prompt: string) => remind(notes, prompt);

  it('gives the facts about what a message names, without old ones or message ids', () => {
    const text = said('how much block does my broom give');
    expect(text).toContain('Game notes on Broom');
    expect(text).toContain('2026-12-31: Broom gives 0.05x Block.');
    expect(text).not.toMatch(/0\.20x|cmsg_/);
  });

  it('keeps to what a long message names, whatever else it says', () => {
    const text = said('Start with the text that was added before the message loaded.\nHow much block does broom give? Then say when the fight starts.');
    expect(text).toContain('Broom gives 0.05x Block.');
    expect(text).not.toContain('Mithril');
  });

  it('says nothing about a message that names nothing of the game', () => {
    expect(said('merge the branch and push it please')).toBe('');
  });

  it('never stops a message, whatever it is handed', () => {
    const run = spawnSync(process.execPath, ['--import', 'tsx', join(ROOT, 'tools/knowledge/hook.ts')], { cwd: ROOT, input: 'not json', encoding: 'utf8' });
    expect([run.status, run.stdout]).toEqual([0, '']);
  });
});
