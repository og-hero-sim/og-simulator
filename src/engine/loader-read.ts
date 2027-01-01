/** Reading the data files for the loader: YAML with line numbers, lists of entries, and what a schema says is wrong. */
import { LineCounter, isMap, isSeq, parseDocument } from 'yaml';
import type { ZodIssue } from 'zod';
import type { Issue, SourceFile } from './loader';

export const CATEGORIES = [
  'items',
  'gear',
  'heroes',
  'blessings',
  'pets',
  'auras',
  'skins',
  'relics',
  'statuses',
  'enemy_traits',
  'enemies',
] as const;
export type Category = (typeof CATEGORIES)[number];

// ------------------------------------------------------------------ YAML reading

export interface RawEntry {
  value: Record<string, unknown>;
  file: string;
  line: number;
}

/** Parse a YAML file, returning the JS value and a function giving the line of each top-level list entry. */
export function readYaml(file: SourceFile, issues: Issue[]): { value: unknown; entryLines: number[] } | null {
  const lineCounter = new LineCounter();
  const doc = parseDocument(file.text, { lineCounter, prettyErrors: false });
  if (doc.errors.length > 0) {
    for (const e of doc.errors) {
      const line = e.linePos?.[0]?.line ?? (e.pos ? lineCounter.linePos(e.pos[0]).line : undefined);
      issues.push({ level: 'error', file: file.path, line, message: `YAML syntax error: ${e.message.split('\n')[0]}` });
    }
    return null;
  }
  const entryLines: number[] = [];
  if (isSeq(doc.contents)) {
    for (const node of doc.contents.items) {
      const offset = (node as { range?: [number, number, number] } | null)?.range?.[0] ?? 0;
      entryLines.push(lineCounter.linePos(offset).line);
    }
  } else if (isMap(doc.contents)) {
    entryLines.push(1);
  }
  return { value: doc.toJS(), entryLines };
}

export function readEntries(file: SourceFile, issues: Issue[]): RawEntry[] {
  const parsed = readYaml(file, issues);
  if (!parsed) return [];
  const { value, entryLines } = parsed;
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) {
    issues.push({ level: 'error', file: file.path, line: 1, message: 'File must contain a list of entries (each starting with "- id: …").' });
    return [];
  }
  const out: RawEntry[] = [];
  value.forEach((v, i) => {
    const line = entryLines[i] ?? 1;
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      issues.push({ level: 'error', file: file.path, line, message: `Entry ${i + 1} is not a mapping.` });
      return;
    }
    const entry = v as Record<string, unknown>;
    if (typeof entry.id !== 'string' || entry.id === '') {
      issues.push({ level: 'error', file: file.path, line, message: `Entry ${i + 1} has no \`id\`.` });
      return;
    }
    out.push({ value: entry, file: file.path, line });
  });
  return out;
}

// ------------------------------------------------------------------ problems

export function zodIssues(issues: ZodIssue[], base: Omit<Issue, 'message' | 'level'>): Issue[] {
  return issues.map((z) => ({
    ...base,
    level: 'error' as const,
    field: z.path.join('.') || undefined,
    message: z.message,
  }));
}
