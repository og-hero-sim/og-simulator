import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Text players see uses the game's own words (owner, 2026-12-25). The game says "Round" ("Best Round 7/12" on the
 * chapter screen, and in its notices), never "wave". In code and data the field is still called `wave`.
 */
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.name === 'node_modules' ? [] : e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : [],
  );

/** Not shown to players: what the bot tells Claude about the pictures, and its database. */
const NOT_SHOWN = ['bot/src/extract.ts', 'bot/src/images.ts', 'bot/src/store.ts'];

/** Every piece of text (strings, templates, JSX) in a file that says "wave"; a bare 'wave' is a field name. */
export function waveTexts(name: string, source: string): string[] {
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    const text = ts.isStringLiteralLike(n) || ts.isJsxText(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n) ? n.text : '';
    if (text !== 'wave' && /\bwaves?\b/i.test(text)) out.push(text.trim());
    ts.forEachChild(n, visit);
  };
  visit(ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return out;
}

describe("the game's own words", () => {
  it('finds "wave" in every kind of text, but not in field names', () => {
    expect(waveTexts('a.tsx', 'const a = <p title="Wave 1">Pick a wave {n}</p>; const b = `wave ${n}`;')).toHaveLength(3);
    expect(waveTexts('a.ts', "const c = { wave: 1 }; const k = 'wave'; const e = 'chapter_wave';")).toEqual([]);
  });

  it('says "round", not "wave", on the site and in the Discord bot', () => {
    const found = [...files('src'), ...files('bot/src')]
      .map((f) => f.split(path.sep).join('/'))
      .filter((f) => !NOT_SHOWN.includes(f))
      .flatMap((f) => waveTexts(f, readFileSync(f, 'utf8')).map((t) => `${f}: ${t}`));
    expect(found).toEqual([]);
  });
});
