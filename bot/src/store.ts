/** The bot's own records on the server (SQLite): submissions, documented chapter-waves, weapon samples, spend. */
import Database from 'better-sqlite3';
import { keyOf } from './chapters';
import type { WeaponSample } from './catalogue';

type SubmissionStatus = 'open' | 'reading' | 'confirm' | 'done' | 'cancelled';

interface SubmissionRow {
  id: number;
  user_id: string;
  thread_id: string | null;
  status: SubmissionStatus;
  gauntlet: number;
  junk: number | null;
  chapter: number | null;
  wave: number | null;
  state_json: string;
  created_at: number;
  updated_at: number;
}

/** A moderator's call on a saved monster: pending → approved → exported (in a bot PR), or rejected. */
type Review = 'pending' | 'approved' | 'rejected' | 'exported';

interface MonsterRow {
  submission_id: number;
  chapter: number;
  wave: number;
  name: string;
  hp: number | null;
  power: number | null;
  power_estimated: number;
  code: string;
}

export interface ItemNote {
  submission_id: number;
  item: string;
  /** The item's text as read from the screenshot. */
  text: string;
  /** Why Claude found it unclear. */
  unclear: string;
  explanation: string | null;
  explained_by: string | null;
}

export interface StoredMonster extends MonsterRow {
  id: number;
  created_at: number;
  review: Review;
  reviewer: string | null;
  pr: number | null;
}

/** A post of the suggestions forum, kept after it's deleted (the leaderboard). */
export interface SuggestionPost {
  id: string;
  title: string;
  author_id: string | null;
  approved: number;
  deleted: number;
  /** A moderator set the author or took it off the count: nothing changes it any more. */
  fixed: number;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  thread_id TEXT,
  status TEXT NOT NULL,
  gauntlet INTEGER NOT NULL DEFAULT 0,
  junk INTEGER,
  chapter INTEGER,
  wave INTEGER,
  state_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS submissions_thread ON submissions(thread_id);
CREATE TABLE IF NOT EXISTS monsters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id INTEGER NOT NULL REFERENCES submissions(id),
  chapter INTEGER NOT NULL,
  wave INTEGER NOT NULL,
  name TEXT NOT NULL,
  hp REAL,
  power REAL,
  power_estimated INTEGER NOT NULL DEFAULT 0,
  code TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS monsters_cw ON monsters(chapter, wave);
CREATE INDEX IF NOT EXISTS monsters_submission ON monsters(submission_id);
CREATE TABLE IF NOT EXISTS weapon_samples (name TEXT NOT NULL, damage REAL NOT NULL, power REAL NOT NULL, monster_id INTEGER);
CREATE TABLE IF NOT EXISTS gauntlets (chapter INTEGER PRIMARY KEY);
CREATE TABLE IF NOT EXISTS traits (name TEXT PRIMARY KEY, icon_path TEXT, tooltip TEXT, seen INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS spend (month TEXT PRIMARY KEY, usd REAL NOT NULL);
CREATE TABLE IF NOT EXISTS usage (
  month TEXT NOT NULL, model TEXT NOT NULL, calls INTEGER NOT NULL, input INTEGER NOT NULL,
  cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL, output INTEGER NOT NULL, usd REAL NOT NULL,
  PRIMARY KEY (month, model)
);
CREATE TABLE IF NOT EXISTS usage_day (
  day TEXT NOT NULL, model TEXT NOT NULL, calls INTEGER NOT NULL, input INTEGER NOT NULL,
  cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL, output INTEGER NOT NULL, usd REAL NOT NULL,
  PRIMARY KEY (day, model)
);
CREATE TABLE IF NOT EXISTS suggestion_posts (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, author_id TEXT,
  approved INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0, fixed INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS suggestion_extra (user_id TEXT PRIMARY KEY, extra INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS puzzle_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  seed TEXT NOT NULL,
  day TEXT,
  code TEXT NOT NULL,
  goal TEXT NOT NULL,
  score REAL NOT NULL,
  note TEXT,
  review TEXT NOT NULL DEFAULT 'none',
  reviewer TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS puzzle_entries_day ON puzzle_entries(day);
CREATE INDEX IF NOT EXISTS puzzle_entries_code ON puzzle_entries(code);
CREATE TABLE IF NOT EXISTS ladder_builds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  league TEXT NOT NULL, code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '', player TEXT, added_by TEXT NOT NULL, added_at INTEGER NOT NULL,
  told INTEGER NOT NULL DEFAULT 0, facts TEXT, facts_rules TEXT
);
CREATE TABLE IF NOT EXISTS ladder_pairs (
  a INTEGER NOT NULL, b INTEGER NOT NULL, won INTEGER NOT NULL, fights INTEGER NOT NULL, rules TEXT NOT NULL,
  PRIMARY KEY (a, b)
);
CREATE TABLE IF NOT EXISTS ticket_log (submission_id INTEGER NOT NULL, at INTEGER NOT NULL, who TEXT NOT NULL, text TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ticket_log_by_sub ON ticket_log (submission_id, at);
CREATE TABLE IF NOT EXISTS item_notes (
  submission_id INTEGER NOT NULL,
  item TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  unclear TEXT NOT NULL,
  explanation TEXT,
  explained_by TEXT,
  PRIMARY KEY (submission_id, item)
);
`;

export class Store {
  readonly db: Database.Database;
  constructor(path = ':memory:', private now: () => number = Date.now) {
    this.db = new Database(path);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(SCHEMA);
    this.migrate();
  }

  /** Columns added after the first release (old databases get them with their defaults). */
  private migrate() {
    const cols = new Set((this.db.prepare('PRAGMA table_info(monsters)').all() as { name: string }[]).map((c) => c.name));
    if (!cols.has('review')) this.db.exec("ALTER TABLE monsters ADD COLUMN review TEXT NOT NULL DEFAULT 'pending'");
    if (!cols.has('reviewer')) this.db.exec('ALTER TABLE monsters ADD COLUMN reviewer TEXT');
    if (!cols.has('pr')) this.db.exec('ALTER TABLE monsters ADD COLUMN pr INTEGER');
    const puzzle = new Set((this.db.prepare('PRAGMA table_info(puzzle_entries)').all() as { name: string }[]).map((c) => c.name));
    if (!puzzle.has('league')) this.db.exec('ALTER TABLE puzzle_entries ADD COLUMN league TEXT');
  }

  close() {
    this.db.close();
  }

  // ---------------------------------------------------------------- submissions

  createSubmission(userId: string, gauntlet: boolean, junk: number | null): number {
    const t = this.now();
    const r = this.db
      .prepare('INSERT INTO submissions (user_id, status, gauntlet, junk, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(userId, 'open', gauntlet ? 1 : 0, junk, t, t);
    return Number(r.lastInsertRowid);
  }

  getSubmission(id: number): SubmissionRow | undefined {
    return this.db.prepare('SELECT * FROM submissions WHERE id = ?').get(id) as SubmissionRow | undefined;
  }

  /** The newest ones first, for the slash commands' suggestions (asked for at every key press, so without their long state). */
  recentSubmissions(limit = 200): Pick<SubmissionRow, 'id' | 'status'>[] {
    return this.db.prepare('SELECT id, status FROM submissions ORDER BY id DESC LIMIT ?').all(limit) as Pick<SubmissionRow, 'id' | 'status'>[];
  }

  byThread(threadId: string): SubmissionRow | undefined {
    return this.db.prepare('SELECT * FROM submissions WHERE thread_id = ? ORDER BY id DESC LIMIT 1').get(threadId) as SubmissionRow | undefined;
  }

  openFor(userId: string): SubmissionRow[] {
    // One per channel: the waves of a full chapter run don't count on their own.
    return this.db.prepare("SELECT * FROM submissions WHERE user_id = ? AND thread_id IS NOT NULL AND status NOT IN ('done', 'cancelled')").all(userId) as SubmissionRow[];
  }

  update(id: number, fields: Partial<Omit<SubmissionRow, 'id' | 'created_at' | 'updated_at'>>) {
    const keys = Object.keys(fields);
    if (!keys.length) return;
    const set = keys.map((k) => `${k} = @${k}`).join(', ');
    this.db.prepare(`UPDATE submissions SET ${set}, updated_at = @updated_at WHERE id = @id`).run({ ...fields, id, updated_at: this.now() });
  }

  /** Open submissions not touched since `before` (ms). */
  idle(before: number): SubmissionRow[] {
    return this.db.prepare("SELECT * FROM submissions WHERE status NOT IN ('done', 'cancelled') AND updated_at < ?").all(before) as SubmissionRow[];
  }

  /**
   * Finished threads still open on Discord: saved ones last touched before `doneBefore`, cancelled ones before
   * `cancelledBefore` (ms). Once a thread is closed its thread_id is cleared, so restarts never lose one.
   */
  closable(doneBefore: number, cancelledBefore: number): SubmissionRow[] {
    return this.db
      .prepare(
        "SELECT * FROM submissions WHERE thread_id IS NOT NULL AND ((status = 'done' AND updated_at < ?) OR (status = 'cancelled' AND updated_at < ?))",
      )
      .all(doneBefore, cancelledBefore) as SubmissionRow[];
  }

  // ---------------------------------------------------------------- monsters

  /** Saves the confirmed monsters of a submission and marks it done, in one go. */
  finish(id: number, monsters: Omit<MonsterRow, 'submission_id'>[], samples: WeaponSample[]) {
    const t = this.now();
    const insM = this.db.prepare(
      'INSERT INTO monsters (submission_id, chapter, wave, name, hp, power, power_estimated, code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    const insS = this.db.prepare('INSERT INTO weapon_samples (name, damage, power) VALUES (?, ?, ?)');
    this.db.transaction(() => {
      for (const m of monsters) insM.run(id, m.chapter, m.wave, m.name, m.hp, m.power, m.power_estimated, m.code, t);
      for (const s of samples) insS.run(s.name, s.damage, s.power);
      this.update(id, { status: 'done' });
    })();
  }

  /** Chapter-waves with a monster. `except`: leave out one submission's own monsters (when it is read again). */
  documented(except?: number): Set<string> {
    // A rejected submission frees its chapter-wave again, so someone can send it properly.
    const rows = this.db.prepare("SELECT DISTINCT chapter, wave FROM monsters WHERE review != 'rejected' AND submission_id != ?").all(except ?? -1) as { chapter: number; wave: number }[];
    return new Set(rows.map(keyOf));
  }

  monstersAt(chapter: number, wave: number): MonsterRow[] {
    return this.db.prepare('SELECT * FROM monsters WHERE chapter = ? AND wave = ?').all(chapter, wave) as MonsterRow[];
  }

  /** A submission's monsters (any review state). */
  monstersOf(submissionId: number): StoredMonster[] {
    return this.db.prepare('SELECT * FROM monsters WHERE submission_id = ? ORDER BY wave').all(submissionId) as StoredMonster[];
  }

  /** Drops a submission's monsters before it is read again (never ones already in a data PR). Returns how many went. */
  clearMonsters(submissionId: number): number {
    return this.db.prepare("DELETE FROM monsters WHERE submission_id = ? AND review != 'exported'").run(submissionId).changes;
  }

  // ---------------------------------------------------------------- ticket transcript (kept after the thread is deleted)

  logTicket(submissionId: number, who: string, text: string) {
    if (!text.trim()) return;
    this.db.prepare('INSERT INTO ticket_log (submission_id, at, who, text) VALUES (?, ?, ?, ?)').run(submissionId, this.now(), who, text);
  }

  ticketLog(submissionId: number): { at: number; who: string; text: string }[] {
    return this.db.prepare('SELECT at, who, text FROM ticket_log WHERE submission_id = ? ORDER BY at, rowid').all(submissionId) as { at: number; who: string; text: string }[];
  }

  /** Sets the moderators' call on every monster of a submission (only ones not yet exported). Returns how many changed. */
  review(submissionId: number, review: 'approved' | 'rejected' | 'pending', reviewer: string): number {
    return this.db
      .prepare("UPDATE monsters SET review = ?, reviewer = ? WHERE submission_id = ? AND review != 'exported'")
      .run(review, reviewer, submissionId).changes;
  }

  /** Monsters by review state, oldest first. */
  byReview(review: Review): StoredMonster[] {
    return this.db.prepare('SELECT * FROM monsters WHERE review = ? ORDER BY id').all(review) as StoredMonster[];
  }

  // ---------------------------------------------------------------- unclear item text and the moderators' explanations

  /** Remembers item text Claude found unclear, so a moderator can explain it (keeps an explanation already given). */
  addUnclear(submissionId: number, item: string, text: string, unclear: string) {
    this.db
      .prepare('INSERT INTO item_notes (submission_id, item, text, unclear) VALUES (?, ?, ?, ?) ON CONFLICT(submission_id, item) DO UPDATE SET text = excluded.text, unclear = excluded.unclear')
      .run(submissionId, item, text, unclear);
  }

  itemNotes(submissionId: number): ItemNote[] {
    return this.db.prepare('SELECT * FROM item_notes WHERE submission_id = ? ORDER BY rowid').all(submissionId) as ItemNote[];
  }

  explain(submissionId: number, item: string, explanation: string, by: string) {
    this.db.prepare('UPDATE item_notes SET explanation = ?, explained_by = ? WHERE submission_id = ? AND item = ?').run(explanation.trim() || null, by, submissionId, item);
  }

  /** The moderators' call on a submission (its monsters share it). */
  reviewOf(submissionId: number): Review | null {
    return (this.db.prepare('SELECT review FROM monsters WHERE submission_id = ? LIMIT 1').get(submissionId) as { review: Review } | undefined)?.review ?? null;
  }

  byPr(pr: number): StoredMonster[] {
    return this.db.prepare('SELECT * FROM monsters WHERE pr = ? ORDER BY id').all(pr) as StoredMonster[];
  }

  markExported(ids: number[], pr: number) {
    const st = this.db.prepare("UPDATE monsters SET review = 'exported', pr = ? WHERE id = ?");
    this.db.transaction(() => ids.forEach((id) => st.run(pr, id)))();
  }

  weaponSamples(): WeaponSample[] {
    return this.db.prepare('SELECT name, damage, power FROM weapon_samples').all() as WeaponSample[];
  }

  // ---------------------------------------------------------------- gauntlets, traits

  addGauntlet(chapter: number) {
    this.db.prepare('INSERT OR IGNORE INTO gauntlets (chapter) VALUES (?)').run(chapter);
  }

  gauntlets(): number[] {
    return (this.db.prepare('SELECT chapter FROM gauntlets').all() as { chapter: number }[]).map((r) => r.chapter);
  }

  /** Remembers a trait; keeps the first icon saved for it. Returns true when the icon is new. */
  saveTrait(name: string, iconPath: string | null, tooltip: string | null): boolean {
    const had = this.db.prepare('SELECT icon_path FROM traits WHERE name = ?').get(name) as { icon_path: string | null } | undefined;
    if (!had) {
      this.db.prepare('INSERT INTO traits (name, icon_path, tooltip) VALUES (?, ?, ?)').run(name, iconPath, tooltip);
      return iconPath !== null;
    }
    this.db.prepare('UPDATE traits SET seen = seen + 1, icon_path = COALESCE(icon_path, ?), tooltip = COALESCE(tooltip, ?) WHERE name = ?').run(iconPath, tooltip, name);
    return had.icon_path === null && iconPath !== null;
  }

  traitIcon(name: string): string | null {
    return (this.db.prepare('SELECT icon_path FROM traits WHERE name = ?').get(name) as { icon_path: string | null } | undefined)?.icon_path ?? null;
  }

  // ---------------------------------------------------------------- spend, settings

  spent(month: string): number {
    return (this.db.prepare('SELECT usd FROM spend WHERE month = ?').get(month) as { usd: number } | undefined)?.usd ?? 0;
  }

  addSpend(month: string, usd: number) {
    this.db.prepare('INSERT INTO spend (month, usd) VALUES (?, ?) ON CONFLICT(month) DO UPDATE SET usd = usd + excluded.usd').run(month, usd);
  }

  /** Records one Claude call: its tokens per model, and its cost in the monthly spend. */
  addUsage(month: string, u: UsageRow, usd: number) {
    this.db.prepare(`INSERT INTO usage (month, model, calls, input, cache_read, cache_write, output, usd) VALUES (?, ?, 1, ?, ?, ?, ?, ?)
      ON CONFLICT(month, model) DO UPDATE SET calls = calls + 1, input = input + excluded.input, cache_read = cache_read + excluded.cache_read,
      cache_write = cache_write + excluded.cache_write, output = output + excluded.output, usd = usd + excluded.usd`)
      .run(month, u.model, u.input, u.cacheRead, u.cacheWrite, u.output, usd);
    this.db.prepare(`INSERT INTO usage_day (day, model, calls, input, cache_read, cache_write, output, usd) VALUES (?, ?, 1, ?, ?, ?, ?, ?)
      ON CONFLICT(day, model) DO UPDATE SET calls = calls + 1, input = input + excluded.input, cache_read = cache_read + excluded.cache_read,
      cache_write = cache_write + excluded.cache_write, output = output + excluded.output, usd = usd + excluded.usd`)
      .run(dayOf(this.now()), u.model, u.input, u.cacheRead, u.cacheWrite, u.output, usd);
    this.addSpend(month, usd);
    this.set('claude:last_model', u.model);
  }

  /** Usage per UTC day ("2026-12-13") from `from` to `to`, both included, all models added up. */
  usageByDay(from: string, to: string): Map<string, UsageTotals> {
    const rows = this.db
      .prepare('SELECT day, SUM(calls) AS calls, SUM(input) AS input, SUM(cache_read) AS cacheRead, SUM(cache_write) AS cacheWrite, SUM(output) AS output, SUM(usd) AS usd FROM usage_day WHERE day BETWEEN ? AND ? GROUP BY day')
      .all(from, to) as (UsageTotals & { day: string })[];
    return new Map(rows.map(({ day, ...r }) => [day, r]));
  }

  /** Months with any Claude spend, newest first. */
  months(): string[] {
    return (this.db.prepare('SELECT month FROM spend UNION SELECT month FROM usage ORDER BY month DESC').all() as { month: string }[]).map((r) => r.month);
  }

  usage(month: string): (UsageRow & { calls: number; usd: number })[] {
    return (this.db.prepare('SELECT model, calls, input, cache_read AS cacheRead, cache_write AS cacheWrite, output, usd FROM usage WHERE month = ? ORDER BY calls DESC').all(month) as (UsageRow & { calls: number; usd: number })[]);
  }

  // ------------------------------------------------------------------ suggestion leaderboard

  /** Adds or updates a post. Null keeps what was known; a moderator's `/credit` always stays. */
  saveSuggestion(p: { id: string; title: string; authorId: string | null; approved: boolean | null; deleted?: boolean }) {
    this.db
      .prepare(
        `INSERT INTO suggestion_posts (id, title, author_id, approved, deleted) VALUES (@id, @title, @author, COALESCE(@approved, 0), @deleted)
         ON CONFLICT(id) DO UPDATE SET
           title = CASE WHEN @title = '' THEN title ELSE @title END,
           author_id = CASE WHEN fixed THEN author_id ELSE COALESCE(author_id, @author) END,
           approved = CASE WHEN fixed THEN approved ELSE COALESCE(@approved, approved) END,
           deleted = @deleted`,
      )
      .run({ id: p.id, title: p.title, author: p.authorId, approved: p.approved === null ? null : Number(p.approved), deleted: Number(p.deleted ?? false) });
  }

  suggestion(id: string): SuggestionPost | undefined {
    return this.db.prepare('SELECT * FROM suggestion_posts WHERE id = ?').get(id) as SuggestionPost | undefined;
  }

  /** Every post ever seen, oldest first (Discord ids grow with time). */
  suggestions(): SuggestionPost[] {
    return this.db.prepare('SELECT * FROM suggestion_posts ORDER BY length(id), id').all() as SuggestionPost[];
  }

  /** `/credit`: the post counts for this player, or (null) for nobody. */
  creditSuggestion(id: string, userId: string | null) {
    this.db.prepare('UPDATE suggestion_posts SET fixed = 1, approved = ?, author_id = COALESCE(?, author_id) WHERE id = ?').run(userId ? 1 : 0, userId, id);
  }

  /** Approved suggestions from before the bot could know, on top of the counted posts. */
  setSuggestionExtra(userId: string, extra: number) {
    this.db.prepare('INSERT INTO suggestion_extra (user_id, extra) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET extra = excluded.extra').run(userId, extra);
  }

  suggestionExtras(): { user_id: string; extra: number }[] {
    return this.db.prepare('SELECT user_id, extra FROM suggestion_extra').all() as { user_id: string; extra: number }[];
  }

  // ------------------------------------------------------------------ placement puzzles

  /** `day` only for today's puzzle on its own day: that's what counts on the leaderboard. */
  addPuzzleEntry(e: Pick<PuzzleEntry, 'user_id' | 'seed' | 'day' | 'code' | 'goal' | 'score' | 'note' | 'review'> & { league?: string | null }): number {
    const r = this.db
      .prepare('INSERT INTO puzzle_entries (user_id, seed, day, code, goal, score, note, review, league, created_at) VALUES (@user_id, @seed, @day, @code, @goal, @score, @note, @review, @league, @at)')
      .run({ league: null, ...e, at: this.now() });
    return Number(r.lastInsertRowid);
  }

  puzzleEntry(id: number): PuzzleEntry | undefined {
    return this.db.prepare('SELECT * FROM puzzle_entries WHERE id = ?').get(id) as PuzzleEntry | undefined;
  }

  /** Every arrangement sent in with this code, first one first. */
  puzzleEntriesOf(code: string): PuzzleEntry[] {
    return this.db.prepare('SELECT * FROM puzzle_entries WHERE code = ? ORDER BY id').all(code) as PuzzleEntry[];
  }

  reviewPuzzle(id: number, review: PuzzleEntry['review'], reviewer: string | null) {
    this.db.prepare('UPDATE puzzle_entries SET review = ?, reviewer = ? WHERE id = ?').run(review, reviewer, id);
  }

  /** Codes officials approved, for tools/placement/entries.txt. */
  approvedPuzzles(): string[] {
    return (this.db.prepare("SELECT code FROM puzzle_entries WHERE review = 'approved' AND league IS NULL GROUP BY code ORDER BY MIN(id)").all() as { code: string }[]).map((r) => r.code);
  }

  /** Arena builds officials approved, with who sent each in first, for tools/arena/entries.txt. */
  approvedArena(): { user_id: string; code: string }[] {
    return this.db.prepare("SELECT user_id, code FROM puzzle_entries WHERE id IN (SELECT MIN(id) FROM puzzle_entries WHERE review = 'approved' AND league IS NOT NULL GROUP BY code) ORDER BY id").all() as { user_id: string; code: string }[];
  }

  /** Builds of a day's arena puzzle that count, by everyone but this player, first one first. */
  arenaSeen(seed: string, day: string, notBy: string): { user_id: string; code: string }[] {
    return this.db.prepare('SELECT user_id, code FROM puzzle_entries WHERE seed = ? AND day = ? AND user_id <> ? AND league IS NOT NULL ORDER BY id').all(seed, day, notBy) as { user_id: string; code: string }[];
  }

  /** The best build of each of the day's top players in an arena league, best first. */
  arenaTop(day: string, league: string, from: number, count: number): { user_id: string; code: string; score: number }[] {
    const rows = this.db.prepare('SELECT user_id, code, score FROM puzzle_entries WHERE day = ? AND league = ? AND score >= ? ORDER BY score DESC, id').all(day, league, from) as { user_id: string; code: string; score: number }[];
    const seen = new Set<string>();
    return rows.filter((r) => !seen.has(r.user_id) && seen.add(r.user_id)).slice(0, count);
  }

  /** Each player's best score per daily puzzle from one day to another, both included; whoever had a score first comes first. */
  puzzleBests(from: string, to: string, league: string | null = null): { user_id: string; day: string; score: number }[] {
    const rows = this.db.prepare('SELECT user_id, day, score FROM puzzle_entries WHERE day BETWEEN ? AND ? AND league IS ? ORDER BY score DESC, id').all(from, to, league) as { user_id: string; day: string; score: number }[];
    const seen = new Set<string>();
    return rows.filter((r) => !seen.has(`${r.day}|${r.user_id}`) && seen.add(`${r.day}|${r.user_id}`));
  }

  /** The days with entries that count, after one day and before another, first one first. */
  puzzleDays(after: string, before: string): string[] {
    return (this.db.prepare('SELECT DISTINCT day FROM puzzle_entries WHERE day > ? AND day < ? ORDER BY day').all(after, before) as { day: string }[]).map((r) => r.day);
  }

  /** The day's best players of the random puzzle, or of the arena puzzle with all its leagues together. */
  puzzleTop(day: string, arena: boolean, count: number): string[] {
    const rows = this.db.prepare(`SELECT user_id FROM puzzle_entries WHERE day = ? AND league IS ${arena ? 'NOT ' : ''}NULL ORDER BY score DESC, id`).all(day) as { user_id: string }[];
    return [...new Set(rows.map((r) => r.user_id))].slice(0, count);
  }

  /** A player's best entry of every daily puzzle so far. */
  puzzleBestsOf(userId: string): PuzzleEntry[] {
    const rows = this.db.prepare('SELECT * FROM puzzle_entries WHERE user_id = ? AND day IS NOT NULL ORDER BY score DESC, id').all(userId) as PuzzleEntry[];
    const seen = new Set<string>();
    return rows.filter((r) => !seen.has(r.seed) && seen.add(r.seed)).sort((a, b) => a.id - b.id);
  }

  // ---- the build ladder (ladder.ts)

  /** The ladder is looked at every few seconds and after every matchup, so both tables are kept here. Only this class writes to them. */
  private builds: readonly LadderRow[] | null = null;
  private pairs: Map<number, LadderPair> | null = null;
  /** Goes up with every change to the ladder. */
  ladderVersion = 0;

  private buildsChanged() {
    this.builds = null;
    this.ladderVersion++;
  }

  /** The new build's number, or null when it's there already. */
  addLadderBuild(b: { league: string; code: string; name: string; player: string | null; added_by: string }, now = Date.now()): number | null {
    const r = this.db.prepare('INSERT OR IGNORE INTO ladder_builds (league, code, name, player, added_by, added_at) VALUES (?, ?, ?, ?, ?, ?)').run(b.league, b.code, b.name, b.player, b.added_by, now);
    this.buildsChanged();
    return r.changes ? Number(r.lastInsertRowid) : null;
  }

  /** In the order they were added. */
  ladderBuilds(): readonly LadderRow[] {
    return (this.builds ??= this.db.prepare('SELECT * FROM ladder_builds ORDER BY id').all() as LadderRow[]);
  }

  private pairMap(): Map<number, LadderPair> {
    return (this.pairs ??= new Map((this.db.prepare('SELECT * FROM ladder_pairs').all() as LadderPair[]).map((p) => [pairId(p.a, p.b), p])));
  }

  ladderPairs(): LadderPair[] {
    return [...this.pairMap().values()];
  }

  /** The result of two builds, whichever way round they're asked for. */
  ladderPair(a: number, b: number): LadderPair | undefined {
    return this.pairMap().get(pairId(a, b));
  }

  /** Nothing is saved for a build that was taken out in the meantime. */
  saveLadderPair(p: LadderPair) {
    const r = this.db.prepare('INSERT OR REPLACE INTO ladder_pairs (a, b, won, fights, rules) SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM ladder_builds WHERE id IN (?, ?)) = 2').run(p.a, p.b, p.won, p.fights, p.rules, p.a, p.b);
    if (!r.changes) return;
    this.pairs?.set(pairId(p.a, p.b), { ...p });
    this.ladderVersion++;
  }

  saveLadderFacts(id: number, name: string, facts: string, rules: string) {
    this.db.prepare('UPDATE ladder_builds SET name = ?, facts = ?, facts_rules = ? WHERE id = ?').run(name, facts, rules, id);
    this.buildsChanged();
  }

  renameLadderBuild(id: number, name: string) {
    this.db.prepare('UPDATE ladder_builds SET name = ? WHERE id = ?').run(name, id);
    this.buildsChanged();
  }

  ladderTold(ids: readonly number[]) {
    const st = this.db.prepare('UPDATE ladder_builds SET told = 1 WHERE id = ?');
    for (const id of ids) st.run(id);
    this.buildsChanged();
  }

  removeLadderBuild(id: number) {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM ladder_pairs WHERE a = ? OR b = ?').run(id, id);
      this.db.prepare('DELETE FROM ladder_builds WHERE id = ?').run(id);
    })();
    this.pairs = null;
    this.buildsChanged();
  }

  get(key: string): string | null {
    return (this.db.prepare('SELECT value FROM kv WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null;
  }

  set(key: string, value: string) {
    this.db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }
}

/** A build of the ladder. */
export interface LadderRow {
  id: number;
  league: string;
  code: string;
  /** Empty until it's worked out from what deals the most damage. */
  name: string;
  player: string | null;
  added_by: string;
  added_at: number;
  /** #mod-channel has its result. */
  told: number;
  /** JSON of LadderFacts, and the rules they were worked out with. */
  facts: string | null;
  facts_rules: string | null;
}

/** How often build `a` beat build `b` (a < b), and with which rules of the simulator. */
interface LadderPair {
  a: number;
  b: number;
  won: number;
  fights: number;
  rules: string;
}

export interface PuzzleEntry {
  id: number;
  user_id: string;
  seed: string;
  day: string | null;
  code: string;
  goal: string;
  /** The arena league, or null for a placement puzzle. */
  league: string | null;
  score: number;
  /** Why the player thinks the simulator scores it wrong. */
  note: string | null;
  review: 'none' | 'pending' | 'approved' | 'rejected';
  reviewer: string | null;
  created_at: number;
}

interface UsageRow { model: string; input: number; cacheRead: number; cacheWrite: number; output: number }

export interface UsageTotals { calls: number; input: number; cacheRead: number; cacheWrite: number; output: number; usd: number }

/** One number for two builds, the same whichever comes first (build numbers stay far below 2^26). */
const pairId = (a: number, b: number) => Math.min(a, b) * 2 ** 26 + Math.max(a, b);

export const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
export const monthOf = (t: number) => new Date(t).toISOString().slice(0, 7);
