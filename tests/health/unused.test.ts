import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stylesheet } from '../css';

/**
 * Keeps dead code out. TypeScript finds unused imports, variables and functions inside a file (noUnusedLocals in
 * tsconfig.json); these tests find what it can't: exports nobody imports, and styles for things that are gone.
 */
const ROOT = join(import.meta.dirname, '..', '..');
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'src', 'bot', 'tools', 'tests', '*.config.ts'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n')
  .filter((f) => /\.(tsx?|mjs|html)$/.test(f));
const read = (f: string): string => {
  try {
    return readFileSync(join(ROOT, f), 'utf8');
  } catch {
    return ''; // deleted, not committed yet
  }
};
const texts = new Map(files.map((f) => [f, read(f)]));

describe('no dead code', () => {
  it('every export is used by another file (if not: drop the export, or the whole thing)', () => {
    const usedIn = new Map<string, Set<string>>();
    for (const [f, text] of texts)
      for (const w of new Set(text.match(/[\w$]+/g))) {
        const at = usedIn.get(w) ?? new Set();
        usedIn.set(w, at.add(f));
      }
    const unused: string[] = [];
    for (const [f, text] of texts) {
      if (!/^(src|bot\/src|tools)\//.test(f)) continue;
      for (const m of text.matchAll(/^export (?:async )?(?:const|let|function|class|interface|type|enum) ([\w$]+)/gm)) if (usedIn.get(m[1]!)!.size < 2) unused.push(`${f}: ${m[1]}`);
    }
    expect(unused).toEqual([]);
  });

  it('every class in the styles is used by the site', () => {
    const code = [...texts].filter(([f]) => f.startsWith('src/')).map(([, t]) => t).join('\n');
    const words = new Set(code.match(/[\w-]+/g));
    // Names put together from pieces: `at-${place}`, `of-${kind}`, ` n${count}`.
    const pieces = [...new Set([...code.matchAll(/(?<=[\s`'"])([a-z][\w-]*-|n)\$\{/g)].map((m) => m[1]!))];
    const selectors = stylesheet.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{[^{}]*\}/g, '{}');
    const classes = new Set([...selectors.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]!));
    expect([...classes].filter((c) => !words.has(c) && !pieces.some((p) => c.startsWith(p)))).toEqual([]);
  });
});
