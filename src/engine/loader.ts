/**
 * Data loader (SPEC §3): YAML → zod-validated game data.
 *
 * - Each category is one database, `<category>.yaml` (items.yaml, gear.yaml …), with complete entries:
 *   in-game corrections are already applied, and `corrections` keeps the wiki's value where they differ.
 *   Also read: `<category>/<name>.yaml` (more complete entries; tests use these) and the item editor's
 *   browser edits, `edits/<category>.yaml`, which override entries field by field (nested objects merge,
 *   lists and values replace, `null` deletes; geometry is replaced as a whole). Plus `stats.yaml`,
 *   `config.yaml` and `training.yaml`.
 * - `old_ids` on an entry redirect references (and old saves) from its earlier ids.
 * - Errors name the file, line, entry and field.
 *
 * Pure: takes file contents, so it runs in Node (see loader-node.ts), tests, and the browser.
 */
import type { ZodTypeAny } from 'zod';
import type { Cell } from './bag';
import { crossCheck, placeable } from './loader-checks';
import { clone, isPlainObject, mergeEntry, refsOf } from './loader-merge';
import { type Category, type RawEntry, CATEGORIES, readEntries, readYaml, zodIssues } from './loader-read';
import { loadArenaBuilds, loadArenaLeagues, loadChapterMonsters, loadConfig, loadPlacementTable, loadRealBuilds, loadStats, loadStrongBuilds, loadTraining } from './loader-tables';
import {
  type ArenaBuild, type ArenaLeagues, type AuraData, type BlessingData, type ChapterMonster, type Config, type EnemyData, type EnemyTraitData,
  type GearData, type HeroData, type ItemData, type PetData, type PlacementTable, type Profile, type RealBuild, type RelicData, type SkinData,
  type StatDef, type StatusData, type StrongBuild, type TrainingData, AuraSchema, BlessingSchema, EnemySchema, EnemyTraitSchema, GearSchema, HeroSchema,
  ItemSchema, PROVENANCE_KEYS, PetSchema, ProfileSchema, RelicSchema, SkinSchema, StatusSchema,
} from './model';

// ------------------------------------------------------------------ public types

export interface SourceFile {
  /** Path relative to the data directory, with forward slashes, e.g. "items.yaml". */
  path: string;
  text: string;
}

export interface Issue {
  level: 'error' | 'warning' | 'info';
  message: string;
  file?: string;
  line?: number;
  entry?: string;
  field?: string;
}

interface OverrideRecord {
  category: Category;
  id: string;
  /** Field path, e.g. "stats.damage.ratio". */
  field: string;
  /** Wiki value (undefined = field was added). */
  from: unknown;
  /** Manual value (undefined = field was deleted). */
  to: unknown;
  file: string;
  line: number;
  source: string;
  verified: boolean;
}

interface EntryMeta {
  category: Category;
  /** "file:line" of every layer this entry came from, wiki first. */
  origins: string[];
  overrides: OverrideRecord[];
  /** Old wiki id when a manual entry renamed it. */
  replaces?: string;
}

/** Geometry normalised to cell objects (see bag.ts). */
interface Placeable {
  shape: Cell[] | null;
  dots: Cell[];
}

export type Item = Omit<ItemData, 'shape' | 'dots'> & Placeable & { meta: EntryMeta };
export type Gear = Omit<GearData, 'shape' | 'dots'> & Placeable & { meta: EntryMeta };
export type Hero = HeroData & { meta: EntryMeta };
export type Blessing = BlessingData & { meta: EntryMeta };
export type Pet = PetData & { meta: EntryMeta };
export type Aura = AuraData & { meta: EntryMeta };
export type Skin = SkinData & { meta: EntryMeta };
export type Relic = RelicData & { meta: EntryMeta };
export type Status = StatusData & { meta: EntryMeta };
type EnemyTrait = EnemyTraitData & { meta: EntryMeta };
export type Enemy = EnemyData & { meta: EntryMeta };

export interface Skill {
  id: string;
  name: string;
  text: string;
  hero: string;
}

/** The arena builds that play on a day, in order. */
export type ArenaDay = readonly ArenaBuild[];

export interface GameData {
  items: Map<string, Item>;
  gear: Map<string, Gear>;
  heroes: Map<string, Hero>;
  blessings: Map<string, Blessing>;
  pets: Map<string, Pet>;
  auras: Map<string, Aura>;
  skins: Map<string, Skin>;
  relics: Map<string, Relic>;
  statuses: Map<string, Status>;
  enemy_traits: Map<string, EnemyTrait>;
  enemies: Map<string, Enemy>;
  /** All hero skills by global id. */
  skills: Map<string, Skill>;
  stats: Map<string, StatDef>;
  config: Config | null;
  /** Combat Training tables (training.yaml); null if the file is missing. */
  training: TrainingData | null;
  /** Chapter monsters collected by the Discord bot (chapter_monsters.yaml); not used in battles yet. */
  chapter_monsters: ChapterMonster[];
  /** What each dot connection is worth (placement_table.yaml); null if the file is missing. */
  placement: PlacementTable | null;
  /** Strong builds for the placement puzzles (strong_builds.yaml). */
  strong_builds: StrongBuild[];
  /** Builds people really play (real_builds.yaml): the puzzles deal their items. */
  real_builds: RealBuild[];
  /** The arena puzzles' leagues (arena_leagues.yaml) and the builds played in them (arena_builds.yaml). */
  arena: ArenaLeagues | null;
  arena_builds: ArenaBuild[];
  /** The builds before a day, when the file changes on that day: a day's puzzle stays the same. */
  arena_before: { from: string; builds: ArenaDay } | null;
  /** Renamed ids per category: old → new. */
  aliases: Record<Category, Map<string, string>>;
}

export interface LoadResult {
  data: GameData;
  issues: Issue[];
  overrides: OverrideRecord[];
  errors: Issue[];
  ok: boolean;
}

export class DataLoadError extends Error {
  constructor(readonly issues: Issue[]) {
    super(`Game data failed to load:\n${issues.filter((i) => i.level === 'error').map(formatIssue).join('\n')}`);
  }
}

export function formatIssue(i: Issue): string {
  const where = [i.file && (i.line ? `${i.file}:${i.line}` : i.file), i.entry, i.field].filter(Boolean).join(' › ');
  return `${i.level.toUpperCase()}${where ? ` ${where}` : ''}: ${i.message}`;
}

// ------------------------------------------------------------------ main

const SCHEMAS: Record<Category, ZodTypeAny> = {
  items: ItemSchema,
  gear: GearSchema,
  heroes: HeroSchema,
  blessings: BlessingSchema,
  pets: PetSchema,
  auras: AuraSchema,
  skins: SkinSchema,
  relics: RelicSchema,
  statuses: StatusSchema,
  enemy_traits: EnemyTraitSchema,
  enemies: EnemySchema,
};

function emptyData(): GameData {
  const aliases = Object.fromEntries(CATEGORIES.map((c) => [c, new Map<string, string>()])) as Record<
    Category,
    Map<string, string>
  >;
  return {
    items: new Map(),
    gear: new Map(),
    heroes: new Map(),
    blessings: new Map(),
    pets: new Map(),
    auras: new Map(),
    skins: new Map(),
    relics: new Map(),
    statuses: new Map(),
    enemy_traits: new Map(),
    enemies: new Map(),
    skills: new Map(),
    stats: new Map(),
    config: null,
    training: null,
    chapter_monsters: [],
    placement: null,
    strong_builds: [],
    real_builds: [],
    arena: null,
    arena_builds: [],
    arena_before: null,
    aliases,
  };
}

/** Load game data from file contents. Never throws on bad data: check `ok` / `errors`. */
export function loadGameData(files: readonly SourceFile[]): LoadResult {
  const issues: Issue[] = [];
  const overrides: OverrideRecord[] = [];
  const data = emptyData();

  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  const layered: Record<Category, { wiki: RawEntry[]; manual: RawEntry[] }> = Object.fromEntries(
    CATEGORIES.map((c) => [c, { wiki: [], manual: [] }]),
  ) as unknown as Record<Category, { wiki: RawEntry[]; manual: RawEntry[] }>;

  for (const file of sorted) {
    if (!/\.ya?ml$/i.test(file.path)) continue;
    if (file.path === 'stats.yaml') {
      loadStats(file, data, issues);
      continue;
    }
    if (file.path === 'config.yaml') {
      loadConfig(file, data, issues);
      continue;
    }
    if (file.path === 'training.yaml') {
      loadTraining(file, data, issues);
      continue;
    }
    if (file.path === 'chapter_monsters.yaml') {
      loadChapterMonsters(file, data, issues);
      continue;
    }
    if (file.path === 'placement_table.yaml') {
      loadPlacementTable(file, data, issues);
      continue;
    }
    if (file.path === 'arena_leagues.yaml') {
      loadArenaLeagues(file, data, issues);
      continue;
    }
    if (file.path === 'arena_builds.yaml') {
      loadArenaBuilds(file, data, issues);
      continue;
    }
    if (file.path === 'strong_builds.yaml') {
      loadStrongBuilds(file, data, issues);
      continue;
    }
    if (file.path === 'real_builds.yaml') {
      loadRealBuilds(file, data, issues);
      continue;
    }
    const db = /^([a-z_]+)(?:\.ya?ml|\/[^/]+)$/.exec(file.path);
    const edits = /^edits\/([a-z_]+)\.ya?ml$/.exec(file.path);
    const category = (edits ?? db)?.[1];
    if (!category || !(CATEGORIES as readonly string[]).includes(category)) {
      issues.push({
        level: 'warning',
        file: file.path,
        message: `Ignored: not a database (<category>.yaml) or edits/<category>.yaml (categories: ${CATEGORIES.join(', ')}).`,
      });
      continue;
    }
    layered[category as Category][edits ? 'manual' : 'wiki'].push(...readEntries(file, issues));
  }
  if (!data.config) issues.push({ level: 'error', file: 'config.yaml', message: 'Missing config.yaml.' });
  if (!sorted.some((f) => f.path === 'stats.yaml')) issues.push({ level: 'error', file: 'stats.yaml', message: 'Missing stats.yaml.' });

  // Merge layers and validate each entry.
  const merged: Record<Category, Map<string, { value: Record<string, unknown>; meta: EntryMeta; where: string }>> =
    Object.fromEntries(CATEGORIES.map((c) => [c, new Map()])) as never;

  for (const category of CATEGORIES) {
    const { wiki, manual } = layered[category];
    const out = merged[category];
    const at = (r: RawEntry) => `${r.file}:${r.line}`;

    const wikiById = new Map<string, RawEntry>();
    for (const r of wiki) {
      const id = r.value.id as string;
      const prev = wikiById.get(id);
      if (prev) {
        issues.push({ level: 'error', file: r.file, line: r.line, entry: id, message: `Duplicate id (also at ${at(prev)}).` });
        continue;
      }
      if ('replaces' in r.value) {
        issues.push({ level: 'error', file: r.file, line: r.line, entry: id, field: 'replaces', message: '`replaces` is only allowed in edits/ files (databases use `old_ids`).' });
      }
      wikiById.set(id, r);
    }
    for (const [id, r] of wikiById) {
      const recs: OverrideRecord[] = [];
      for (const c of Array.isArray(r.value.corrections) ? (r.value.corrections as Record<string, unknown>[]) : []) {
        if (!isPlainObject(c) || typeof c.field !== 'string') continue;
        const to = c.field.split('.').reduce<unknown>((v, k) => (isPlainObject(v) ? v[k] : undefined), r.value);
        recs.push({ category, id, field: c.field, from: c.wiki, to, file: r.file, line: r.line, source: String(c.source ?? 'manual'), verified: c.verified === true });
      }
      for (const old of Array.isArray(r.value.old_ids) ? (r.value.old_ids as unknown[]) : []) {
        if (typeof old !== 'string' || old === id) continue;
        if (wikiById.has(old)) issues.push({ level: 'error', file: r.file, line: r.line, entry: id, field: 'old_ids', message: `"${old}" is still the id of another entry.` });
        else data.aliases[category].set(old, id);
      }
      overrides.push(...recs);
      out.set(id, { value: clone(r.value), meta: { category, origins: [at(r)], overrides: recs }, where: at(r) });
    }

    // Manual entries apply in file order; one id may appear in several files (e.g. corrections
    // and an effects batch), but only once per file.
    const manualSeen = new Map<string, RawEntry>();
    const manualFields = new Map<string, Map<string, string>>(); // id → field → file:line that set it
    for (const r of manual) {
      const id = r.value.id as string;
      const key = `${r.file}\u0000${id}`;
      const prev = manualSeen.get(key);
      if (prev) {
        issues.push({ level: 'error', file: r.file, line: r.line, entry: id, message: `Duplicate edit (also at ${at(prev)}).` });
        continue;
      }
      manualSeen.set(key, r);

      const replaces = r.value.replaces;
      let baseId: string | undefined = id;
      if (replaces !== undefined) {
        if (typeof replaces !== 'string' || !wikiById.has(replaces)) {
          issues.push({ level: 'error', file: r.file, line: r.line, entry: id, field: 'replaces', message: `No entry "${String(replaces)}" to replace.` });
          continue;
        }
        if (wikiById.has(id)) {
          issues.push({ level: 'error', file: r.file, line: r.line, entry: id, message: `Can't rename "${replaces}" to "${id}": a wiki entry already has that id.` });
          continue;
        }
        baseId = replaces;
      }

      const base = baseId !== undefined ? out.get(baseId) : undefined;
      if (base) {
        const setBy = manualFields.get(id) ?? manualFields.get(baseId!) ?? new Map<string, string>();
        for (const field of Object.keys(r.value)) {
          if ((PROVENANCE_KEYS as readonly string[]).includes(field) || ['id', 'replaces', 'confirmed'].includes(field)) continue;
          const earlier = setBy.get(field);
          if (earlier) {
            issues.push({ level: 'warning', file: r.file, line: r.line, entry: id, field, message: `Also set at ${earlier}; this later file wins.` });
          }
          setBy.set(field, at(r));
        }
        manualFields.set(id, setBy);
        const recs: OverrideRecord[] = [];
        const value = mergeEntry(base.value, r.value, (field, from, to) =>
          recs.push({
            category,
            id,
            field,
            from,
            to,
            file: r.file,
            line: r.line,
            source: String(r.value.source ?? 'manual'),
            verified: r.value.verified === true,
          }),
        );
        value.id = id;
        // `confirmed: true` marks the whole entry as checked in-game (SPEC §10).
        if (r.value.confirmed === true && value.verified !== true) {
          recs.push({ category, id, field: 'verified', from: value.verified, to: true, file: r.file, line: r.line, source: String(r.value.source ?? 'manual'), verified: true });
          value.verified = true;
        }
        out.delete(baseId!);
        const meta: EntryMeta = { ...base.meta, origins: [...base.meta.origins, at(r)], overrides: [...base.meta.overrides, ...recs] };
        if (replaces !== undefined) {
          meta.replaces = replaces as string;
          data.aliases[category].set(replaces as string, id);
          issues.push({ level: 'info', file: r.file, line: r.line, entry: id, message: `Renamed wiki entry "${replaces}" to "${id}".` });
        }
        if (recs.length === 0 && replaces === undefined && typeof r.value.notes !== 'string' && r.value.confirmed !== true) {
          issues.push({ level: 'warning', file: r.file, line: r.line, entry: id, message: 'Edit matches the database entry exactly and adds no notes; it changes nothing.' });
        }
        out.set(id, { value, meta, where: `${base.where} + ${at(r)}` });
        overrides.push(...recs);
      } else {
        manualFields.set(id, new Map(Object.keys(r.value).map((k) => [k, at(r)])));
        out.set(id, { value: clone(r.value), meta: { category, origins: [at(r)], overrides: [] }, where: at(r) });
      }
    }
  }

  // Redirect references to renamed entries.
  for (const category of CATEGORIES) {
    for (const [id, { value, where }] of merged[category]) {
      for (const ref of refsOf(category, value)) {
        const to = data.aliases[ref.target].get(ref.get());
        if (to) {
          issues.push({
            level: 'info',
            file: where,
            entry: id,
            field: ref.field,
            message: `Reference "${ref.get()}" redirected to renamed entry "${to}".`,
          });
          ref.set(to);
        }
      }
    }
  }

  // Validate.
  for (const category of CATEGORIES) {
    for (const [id, { value, meta, where }] of merged[category]) {
      const { replaces: _r, confirmed: _c, ...clean } = value;
      if (_c === true) clean.verified = true;
      const res = SCHEMAS[category].safeParse(clean);
      if (!res.success) {
        issues.push(...zodIssues(res.error.issues, { file: where, entry: id }));
        continue;
      }
      const entity = { ...(res.data as Record<string, unknown>), meta };
      if (category === 'items' || category === 'gear') {
        if (!placeable(entity, id, where, issues)) continue;
      }
      (data[category] as Map<string, unknown>).set(id, entity);
    }
  }

  crossCheck(data, merged, issues);

  const errors = issues.filter((i) => i.level === 'error');
  return { data, issues, overrides, errors, ok: errors.length === 0 };
}

/** Throwing variant: returns the data or throws DataLoadError listing every error. */
export function loadGameDataOrThrow(files: readonly SourceFile[]): LoadResult {
  const res = loadGameData(files);
  if (!res.ok) throw new DataLoadError(res.issues);
  return res;
}

// ------------------------------------------------------------------ profile

interface ProfileLoadResult {
  profile: Profile | null;
  issues: Issue[];
  ok: boolean;
}

/**
 * Load profile/profile.yaml and check that everything it names exists. Rule checks
 * (capacity, class, gear slots, pet cost, blessing ranges) are phase 3.
 */
export function loadProfile(file: SourceFile, data: GameData): ProfileLoadResult {
  const issues: Issue[] = [];
  const done = (profile: Profile | null) => ({ profile, issues, ok: !issues.some((i) => i.level === 'error') });
  const parsed = readYaml(file, issues);
  if (!parsed) return done(null);
  const res = ProfileSchema.safeParse(parsed.value);
  if (!res.success) {
    issues.push(...zodIssues(res.error.issues, { file: file.path }));
    return done(null);
  }
  const p = res.data;
  const err = (field: string, message: string) => issues.push({ level: 'error', file: file.path, field, message });
  const known = (map: Map<string, unknown>, id: string, field: string, what: string) => {
    if (!map.has(id)) err(field, `Unknown ${what} "${id}".`);
  };

  for (const key of Object.keys(p.detailed_stats)) {
    const def = data.stats.get(key);
    if (!def) err(`detailed_stats.${key}`, `Unknown stat "${key}" (not in data/stats.yaml).`);
    else if (def.group === 'basic') err(`detailed_stats.${key}`, `"${key}" is a basic stat; put it under basic_stats.`);
    else if (!def.in_stat_details) err(`detailed_stats.${key}`, `"${key}" isn't on the Stat Details screen.`);
  }
  const maxStars = data.config?.heroes.max_stars;
  const owned = new Set<string>();
  p.heroes.forEach((h, i) => {
    known(data.heroes, h.id, `heroes.${i}.id`, 'hero');
    if (owned.has(h.id)) err(`heroes.${i}.id`, `Hero "${h.id}" is listed twice.`);
    owned.add(h.id);
    if (maxStars !== undefined && h.stars > maxStars) err(`heroes.${i}.stars`, `Stars must be 0–${maxStars}.`);
    h.links.forEach((l, j) => known(data.skills, l, `heroes.${i}.links.${j}`, 'skill'));
    h.blessings?.equipped.forEach((b, j) => known(data.blessings, b.id, `heroes.${i}.blessings.equipped.${j}.id`, 'blessing'));
  });
  if (p.active_hero && !owned.has(p.active_hero)) err('active_hero', `"${p.active_hero}" is not among the heroes listed in the profile.`);
  const gear: [string, { id: string } | null][] = [
    ['gear.weapon', p.gear.weapon],
    ['gear.shield', p.gear.shield],
    ...p.gear.rings.map((g, i): [string, { id: string }] => [`gear.rings.${i}`, g]),
    ...p.gear.gloves.map((g, i): [string, { id: string }] => [`gear.gloves.${i}`, g]),
  ];
  for (const [field, g] of gear) if (g) known(data.gear, g.id, `${field}.id`, 'gear');
  p.pets.forEach((pet, i) => known(data.pets, pet.id, `pets.${i}.id`, 'pet'));
  if (p.aura) known(data.auras, p.aura, 'aura', 'aura');
  p.skins.forEach((s, i) => known(data.skins, s.id, `skins.${i}.id`, 'skin'));
  p.equipped_skins.forEach((id, i) => known(data.skins, id, `equipped_skins.${i}`, 'skin'));
  p.artifacts.forEach((a, i) => known(data.gear, a.id, `artifacts.${i}.id`, 'gear'));
  p.relics.forEach((r, i) => known(data.relics, r.id, `relics.${i}.id`, 'relic'));
  return done(p);
}
