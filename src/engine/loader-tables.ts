/** The data files that aren't databases of entries (stats.yaml, config.yaml, training.yaml …), each checked with its own schema. */
import type { GameData, Issue, SourceFile } from './loader';
import { readYaml, zodIssues } from './loader-read';
import {
  ArenaBuildsFileSchema, ArenaLeaguesFileSchema, ChapterMonstersFileSchema, ConfigSchema, PlacementTableSchema, RealBuildsFileSchema,
  StatRegistrySchema, StrongBuildsFileSchema, TrainingDataSchema,
} from './model';

// ------------------------------------------------------------------ stats.yaml / config.yaml

export function loadStats(file: SourceFile, data: GameData, issues: Issue[]): void {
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

export function loadConfig(file: SourceFile, data: GameData, issues: Issue[]): void {
  const parsed = readYaml(file, issues);
  if (!parsed) return;
  const res = ConfigSchema.safeParse(parsed.value);
  if (!res.success) {
    issues.push(...zodIssues(res.error.issues, { file: file.path }));
    return;
  }
  data.config = res.data;
}

export function loadTraining(file: SourceFile, data: GameData, issues: Issue[]): void {
  const parsed = readYaml(file, issues);
  if (!parsed) return;
  const res = TrainingDataSchema.safeParse(parsed.value);
  if (!res.success) {
    issues.push(...zodIssues(res.error.issues, { file: file.path }));
    return;
  }
  const t = res.data;
  const levels = t.ranks.reduce((a, r) => a + r.numbers, 0);
  for (const s of ['hp', 'atk', 'block'] as const) {
    if (t.rank_bonus[s].length !== levels) issues.push({ level: 'error', file: file.path, field: `rank_bonus.${s}`, message: `Has ${t.rank_bonus[s].length} values; the ranks have ${levels} levels.` });
    if (t.track[s].length !== (levels - 1) * t.upgrades_per_rank + 1)
      issues.push({ level: 'error', file: file.path, field: `track.${s}`, message: `Has ${t.track[s].length} tiers; ${levels} rank levels need ${(levels - 1) * t.upgrades_per_rank + 1}.` });
  }
  data.training = t;
}

export function loadPlacementTable(file: SourceFile, data: GameData, issues: Issue[]): void {
  const parsed = readYaml(file, issues);
  if (!parsed) return;
  const res = PlacementTableSchema.safeParse(parsed.value);
  if (!res.success) issues.push(...zodIssues(res.error.issues, { file: file.path }));
  else data.placement = res.data;
}

export function loadStrongBuilds(file: SourceFile, data: GameData, issues: Issue[]): void {
  const parsed = readYaml(file, issues);
  if (!parsed) return;
  const res = StrongBuildsFileSchema.safeParse(parsed.value);
  if (!res.success) issues.push(...zodIssues(res.error.issues, { file: file.path }));
  else data.strong_builds = res.data.builds;
}

export function loadRealBuilds(file: SourceFile, data: GameData, issues: Issue[]): void {
  const parsed = readYaml(file, issues);
  if (!parsed) return;
  const res = RealBuildsFileSchema.safeParse(parsed.value);
  if (!res.success) issues.push(...zodIssues(res.error.issues, { file: file.path }));
  else data.real_builds = res.data.builds;
}

export function loadArenaLeagues(file: SourceFile, data: GameData, issues: Issue[]): void {
  const parsed = readYaml(file, issues);
  if (!parsed) return;
  const res = ArenaLeaguesFileSchema.safeParse(parsed.value);
  if (!res.success) issues.push(...zodIssues(res.error.issues, { file: file.path }));
  else data.arena = res.data;
}

export function loadArenaBuilds(file: SourceFile, data: GameData, issues: Issue[]): void {
  const parsed = readYaml(file, issues);
  if (!parsed) return;
  const res = ArenaBuildsFileSchema.safeParse(parsed.value);
  if (!res.success) issues.push(...zodIssues(res.error.issues, { file: file.path }));
  else {
    const { from, builds } = res.data;
    data.arena_builds = builds.filter((b) => !b.gone);
    if (from) data.arena_before = { from, builds: builds.filter((b) => b.was !== undefined).sort((a, b) => a.was! - b.was!).map((b) => ({ ...b, wins: b.was_wins })) };
  }
}

export function loadChapterMonsters(file: SourceFile, data: GameData, issues: Issue[]): void {
  const parsed = readYaml(file, issues);
  if (!parsed) return;
  const res = ChapterMonstersFileSchema.safeParse(parsed.value);
  if (!res.success) {
    issues.push(...zodIssues(res.error.issues, { file: file.path }));
    return;
  }
  const seen = new Set<string>();
  for (const m of res.data ?? []) {
    if (seen.has(m.id)) issues.push({ level: 'error', file: file.path, entry: m.id, message: 'Duplicate id.' });
    seen.add(m.id);
  }
  data.chapter_monsters = res.data ?? [];
}
