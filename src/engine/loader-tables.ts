/** The data files that aren't databases of entries (stats.yaml, config.yaml, training.yaml …), each checked with its own schema. */
import type { ZodType, ZodTypeDef } from 'zod';
import type { GameData, Issue, SourceFile } from './loader';
import { readYaml, zodIssues } from './loader-read';
import {
  ArenaBuildsFileSchema, ArenaLeaguesFileSchema, ChapterMonstersFileSchema, ConfigSchema, PlacementTableSchema, RealBuildsFileSchema,
  StatRegistrySchema, StrongBuildsFileSchema, TrainingDataSchema,
} from './model';

/** The file's content if it fits its schema; undefined (with the reasons in `issues`) if it doesn't. */
function checked<T>(file: SourceFile, schema: ZodType<T, ZodTypeDef, unknown>, issues: Issue[]): T | undefined {
  const parsed = readYaml(file, issues);
  if (!parsed) return undefined;
  const res = schema.safeParse(parsed.value);
  if (res.success) return res.data;
  issues.push(...zodIssues(res.error.issues, { file: file.path }));
  return undefined;
}

function loadStats(file: SourceFile, data: GameData, issues: Issue[]): void {
  const parsed = readYaml(file, issues);
  if (!parsed) return;
  const res = StatRegistrySchema.safeParse(parsed.value);
  if (!res.success) {
    for (const z of res.error.issues) {
      const idx = typeof z.path[1] === 'number' ? z.path[1] : undefined;
      const raw = idx !== undefined ? (parsed.value as { stats: { id?: string }[] }).stats[idx] : undefined;
      issues.push({ level: 'error', file: file.path, entry: raw?.id, field: z.path.slice(2).join('.') || undefined, message: z.message });
    }
    return;
  }
  for (const s of res.data.stats) {
    if (data.stats.has(s.id)) issues.push({ level: 'error', file: file.path, entry: s.id, message: 'Duplicate stat id.' });
    data.stats.set(s.id, s);
  }
}

function loadTraining(file: SourceFile, data: GameData, issues: Issue[]): void {
  const t = checked(file, TrainingDataSchema, issues);
  if (!t) return;
  const levels = t.ranks.reduce((a, r) => a + r.numbers, 0);
  for (const s of ['hp', 'atk', 'block'] as const) {
    if (t.rank_bonus[s].length !== levels) issues.push({ level: 'error', file: file.path, field: `rank_bonus.${s}`, message: `Has ${t.rank_bonus[s].length} values; the ranks have ${levels} levels.` });
    if (t.track[s].length !== (levels - 1) * t.upgrades_per_rank + 1)
      issues.push({ level: 'error', file: file.path, field: `track.${s}`, message: `Has ${t.track[s].length} tiers; ${levels} rank levels need ${(levels - 1) * t.upgrades_per_rank + 1}.` });
  }
  data.training = t;
}

function loadArenaBuilds(file: SourceFile, data: GameData, issues: Issue[]): void {
  const res = checked(file, ArenaBuildsFileSchema, issues);
  if (!res) return;
  const { from, builds } = res;
  data.arena_builds = builds.filter((b) => !b.gone);
  if (from) data.arena_before = { from, builds: builds.filter((b) => b.was !== undefined).sort((a, b) => a.was! - b.was!).map((b) => ({ ...b, wins: b.was_wins })) };
}

function loadChapterMonsters(file: SourceFile, data: GameData, issues: Issue[]): void {
  const monsters = checked(file, ChapterMonstersFileSchema, issues);
  if (!monsters) return;
  const seen = new Set<string>();
  for (const m of monsters) {
    if (seen.has(m.id)) issues.push({ level: 'error', file: file.path, entry: m.id, message: 'Duplicate id.' });
    seen.add(m.id);
  }
  data.chapter_monsters = monsters;
}

/** What reads each of these files into the game data. */
export const TABLES: ReadonlyMap<string, (file: SourceFile, data: GameData, issues: Issue[]) => void> = new Map([
  ['stats.yaml', loadStats],
  ['config.yaml', (file, data, issues) => void (data.config = checked(file, ConfigSchema, issues) ?? data.config)],
  ['training.yaml', loadTraining],
  ['chapter_monsters.yaml', loadChapterMonsters],
  ['placement_table.yaml', (file, data, issues) => void (data.placement = checked(file, PlacementTableSchema, issues) ?? data.placement)],
  ['arena_leagues.yaml', (file, data, issues) => void (data.arena = checked(file, ArenaLeaguesFileSchema, issues) ?? data.arena)],
  ['arena_builds.yaml', loadArenaBuilds],
  ['strong_builds.yaml', (file, data, issues) => void (data.strong_builds = checked(file, StrongBuildsFileSchema, issues)?.builds ?? data.strong_builds)],
  ['real_builds.yaml', (file, data, issues) => void (data.real_builds = checked(file, RealBuildsFileSchema, issues)?.builds ?? data.real_builds)],
]);
