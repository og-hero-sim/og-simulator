/** What was read from a blessing screenshot (blessings.ts), matched with the hero and blessings in the data. */
import type { GameData, Hero } from '../loader';
import type { BlessingData, Rarity } from '../model';
import type { BlessingShot, BlessingText } from './blessings';

export interface MatchedBlessing {
  id: string;
  rarity: Rarity;
  value: number;
  /** The value read, the percentage above it and the possible values agree. */
  sure: boolean;
}

export interface MatchedRow {
  row: BlessingText;
  /** Null: no blessing in the data reads like this. */
  blessing: MatchedBlessing | null;
}

export interface MatchedShot {
  /** The hero on the screenshot, by name, else by a blessing only one hero can have. */
  hero: Hero | null;
  rows: MatchedRow[];
}

/** Letters the reader mixes up count as the same; spaces, brackets and capitals don't count. */
const plain = (s: string) =>
  s
    .replace(/[Il1|!]/g, 'i')
    .toLowerCase()
    .replace(/5/g, 's')
    .replace(/0/g, 'o')
    .replace(/[^a-z]/g, '');

/** The simulator says "[Sword] Weapon DMG" and "[Fire] Magic DMG" where the game says "[Sword] DMG". */
const label = (s: string) => plain(s.replace(/\b(Weapon|Magic) DMG/g, 'DMG').replace('…', ''));

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length]!;
}

/** The closest of the choices, when no more than `most` of its letters differ. */
function closest<T>(read: string, choices: { of: T; label: string }[], most: number): T | null {
  let best: T | null = null;
  let bestOff = most;
  for (const c of choices) {
    if (!c.label) continue;
    const off = editDistance(read, c.label) / Math.max(c.label.length, read.length);
    if (off < bestOff || (off === bestOff && best === null)) {
      bestOff = off;
      best = c.of;
    }
  }
  return best;
}

const DIGITS: Readonly<Record<string, string>> = { I: '1', l: '1', B: '8', O: '0', Z: '2', S: '5' };

/** "Crit DMG +6.97% (Unique)" → its words, value and whether it's a hero's own. */
export function splitBlessingText(text: string): { words: string; value: number | null; unique: boolean } {
  const unique = /\(\s*[Ul]/.test(text);
  // A faint decimal point can read as a space.
  const m = /([+-])\s*([\dIlBOZS]+(?:[.\s][\dIlBOZS]+)?)\s*(%|sec)?/.exec(text);
  const value = m ? Number(m[1] + m[2]!.replace(/\s/, '.').replace(/[IlBOZS]/g, (c) => DIGITS[c]!)) : null;
  const words = text.replace(/\([^)]*\)?\s*$/, '');
  return { words: m ? words.replace(m[0], ' ') : words, value, unique };
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/** Rarity and value of a blessing from the percentage above it and the value read (either can be missing). */
export function rollOf(def: BlessingData, bands: Readonly<Partial<Record<Rarity, readonly [number, number]>>>, percent: number | null, value: number | null): Omit<MatchedBlessing, 'id'> | null {
  const options: { rarity: Rarity; value: number; off: number; percentFits: boolean }[] = [];
  for (const [r, v] of Object.entries(def.values)) {
    const rarity = r as Rarity;
    const band = bands[rarity];
    if (!v || !band) continue;
    if ('value' in v) {
      options.push({ rarity, value: v.value, off: value === null ? 1 : Math.abs(v.value - value), percentFits: percent === band[1] });
      continue;
    }
    const inBand = percent !== null && percent >= band[0] && percent <= band[1];
    if (inBand) {
      const exact = round2(v.min + ((percent - band[0]) / (band[1] - band[0])) * (v.max - v.min));
      options.push({ rarity, value: exact, off: value === null ? 1 : Math.abs(exact - value), percentFits: true });
    } else if (value !== null && value >= v.min && value <= v.max) options.push({ rarity, value, off: 0, percentFits: false });
  }
  options.sort((a, b) => Number(b.percentFits) - Number(a.percentFits) || a.off - b.off);
  const best = options[0];
  // The game cuts or rounds the last digit.
  return best ? { rarity: best.rarity, value: best.off < 0.015 && value !== null ? value : best.value, sure: best.percentFits && best.off < 0.015 } : null;
}

/** `heroId`: the hero the blessings are for, for texts several heroes have (Evasion). */
export function matchBlessingShot(shot: BlessingShot, data: GameData, heroId?: string): MatchedShot {
  const heroes = [...data.heroes.values()];
  const named = shot.heroName ? closest(plain(shot.heroName), heroes.map((h) => ({ of: h, label: plain(h.name) })), 0.3) : null;
  const defs = [...data.blessings.values()];
  // Blessings that raise the same stat are written alike (Lua's own Healing Power Enhance: "Healing Effect").
  const written = (d: BlessingData): string[] => {
    const skill = d.buffs_skill ? `${data.skills.get(d.buffs_skill)?.name ?? ''} ` : '';
    const own = [d.game_text, d.effect_text, d.name].filter((t): t is string => !!t).map((t) => skill + t);
    const alike = d.stat ? defs.filter((x) => x.stat === d.stat && x.game_text).map((x) => x.game_text!) : [];
    return [...new Set([...own, ...alike].map(label))];
  };
  const match = (forHero: string | undefined) =>
    shot.rows.map((row): { row: BlessingText; def: BlessingData | null; value: number | null } => {
      const { words, value, unique } = splitBlessingText(row.text);
      const own = defs.filter((d) => (d.kind === 'unique') === unique);
      // The hero's own first: of equally close ones the first is taken.
      own.sort((a, b) => Number(b.hero === forHero) - Number(a.hero === forHero));
      return { row, value, def: closest(plain(words), own.flatMap((d) => written(d).map((l) => ({ of: d, label: l }))), 0.3) };
    });
  const wanted = named?.id ?? heroId;
  const rows = match(wanted);
  // No name in the picture: a skill of one hero tells whose it is.
  const byBlessing = named ? undefined : rows.map((r) => r.def).find((d) => d?.kind === 'unique' && d.buffs_skill)?.hero;
  const hero = named ?? (byBlessing ? (data.heroes.get(byBlessing) ?? null) : null);
  const bands = data.config!.blessings.roll_percent;
  return {
    hero,
    rows: (hero && hero.id !== wanted ? match(hero.id) : rows).map(({ row, def, value }) => {
      const roll = def && rollOf(def, bands, row.percent, value);
      return { row, blessing: def && roll ? { id: def.id, ...roll } : null };
    }),
  };
}
