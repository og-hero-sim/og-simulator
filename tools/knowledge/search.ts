/**
 * Finds what the project knows about a question: which things of the game it names (by full name, short name, nickname
 * or a misspelling), then every piece that mentions them or uses the same words.
 */
import { parse } from 'yaml';
import { type Chunk, type Kind, type SourceText, type Sure, SURE, chunksOf, readSources } from './sources';

export interface Thing {
  category: string;
  id: string;
  name: string;
  /** The entry itself; a skill or artifact points to the hero or weapon it belongs to. */
  chunk: Chunk;
}

/** What players and the owner type, where the data has no `aliases` for it. Left: as typed, right: what it means. */
const SHORT: Record<string, string> = {
  pf: 'primal flame',
  cs: 'celestial shield',
  sov: 'staff of vitality',
  smite: 'divine smite',
  zerk: 'berserk',
  cd: 'cooldown',
  'spike ring': 'ring of chaotic spikes',
  'archmage ring': "archwizard's ring",
  'archmages ring': "archwizard's ring",
  'plague gloves': 'gloves of plague',
  antiheal: 'healing reduction',
  'anti heal': 'healing reduction',
  'pile of coins': 'pile of gold',
  'big spider': 'large venomous spider',
  manticore: 'sealed manticore',
  mage: 'meow mage',
  rod: 'lightning rod wand',
  siren: 'seiren',

};
/** "How long does IF stun": Instant Freeze, not the word "if". */
const INSTANT_FREEZE = /\bIF\b|(?<=\b(?:does|the|my|with|of|an|2|3) )if\b/g;
/** Words with the same meaning in the notes. */
const SAME: string[][] = [
  ['coin', 'cost', 'price', 'value'],
  ['heal', 'healing'],
  ['stack', 'stacking', 'add', 'both'],
  ['1', 'one'],
  ['2', 'two', 'second', 'twice', 'double'],
  ['3', 'three'],
  ['limit', 'cap', 'maximum', 'most', 'max'],
  ['min', 'minimum', 'floor', 'lowest', 'least', 'below'],
  ['many', 'number'],
  ['forever', 'infinite', 'endless', 'never', 'loop'],
  ['full', 'empty', 'space', 'storage'],
  ['land', 'cast', 'delay', 'timing'],
  ['start', 'beginning', 'opening', 'first'],
  ['die', 'death', 'dead', 'kill', 'lethal'],
  ['same', 'simultaneous', 'mutual'],
  ['stronger', 'increase', 'more'],
  ['lot', 'threshold', 'stack'],
  ['wrong', 'bug'],
  ['best', 'top', 'strongest', 'highest'],
  ['damage', 'hit', 'dealt'],
  ['spell', 'staff', 'bag', 'build'],
  ['stop', 'block', 'cancel', 'prevent', 'nothing'],
  ['work', 'rule'],
  ['long', 'last', 'duration', 'second'],
  ['beat', 'counter', 'win', 'lose'],
  ['repeat', 'recast'],
  ['attack', 'swing'],
  ['mob', 'monster', 'enemy'],
  ['switch', 'swap', 'change'],
  ['double', 'x2', '2x'],
  ['star', '★'],
  ['delay', 'timing', 'apart'],
  ['dodge', 'evade', 'evasion', 'miss'],
  ['recipe', 'components', 'merge', 'make', 'craft'],
  ['size', 'shape', 'footprint', 'cell'],
  ['reduction', 'reduce', 'less'],
  ['unlock', 'supplies', 'starting'],
];
const STOP = new Set(
  'a an and any are as at be been but by can could did do does doe for from get give had has have how i if in is it its just like me my much no not of on or our should so than that the their them then there they this to up us use was we were what when where which who why will with work would you your about exactly good really actually tell explain game'.split(' '),
);
/** Names that are also plain words: in running text they only count with a capital letter. */
const PLAIN = new Set(['target', 'rock', 'charge', 'wish', 'scream', 'echo', 'focus', 'junk', 'dragon', 'fairy', 'counter', 'torch', 'whip', 'pursuit', 'charm', 'training', 'evade', 'hawk', 'tiger', 'spear', 'spark', 'bleed', 'mage', 'rod', 'hp', 'hound', 'swift', 'cloud', 'drake', 'maestro', 'fighter', 'archer', 'sniper', 'pig', 'boot', 'branch', 'impact', 'walker', 'amp', 'inst', 'ed', 'cn', 'if', 'pot', 'golem']);

/** When the notes begin. */
const FIRST_DAY = Date.parse('2026-12-10');
/** "Is my Smite mythic", not "does it eat my block". */
const OWN = /\b(?:is|are|was|were|whats?|which|stars?)\b(?:(?!\bfor\b).)*\bmy\b|\bdo i (?:have|own)\b|\bdid i\b|\byaras?\b/i;

const SPELLED: Record<string, string> = {
  stave: 'staff',
  dmg: 'damage',
  wep: 'weapon',
  ch: 'chapter',
  chap: 'chapter',
  lvl: 'level',
  health: 'hp',
  outfit: 'skin',
  money: 'coin',
  begin: 'start',
};
const stem = (w: string) => {
  const one = w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
  return Object.hasOwn(SPELLED, one) ? SPELLED[one]! : one;
};
export const words = (text: string) => text.toLowerCase().replace(/['’`]/g, '').match(/[\p{L}\p{N}★]+/gu)?.map(stem) ?? [];

/** Fewest letters to change, add, drop or swap; stops caring above 2. */
function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
}

interface Term {
  tokens: string[];
  things: Set<Thing>;
}

export interface Found {
  chunk: Chunk;
  score: number;
}
export interface Answer {
  question: string;
  /** "mithrill" read as "mithril". */
  readAs: [string, string][];
  things: Thing[];
  /** The question's own words: an entry too long to show whole is cut around them. */
  words: Set<string>;
  /** The question asks something about them, not just who they are. */
  specific: boolean;
  /** Best match first. Nothing that matches is left out. */
  all: Found[];
}

type Entry = Record<string, unknown> & { id: string; name?: string };
const named = (v: unknown): string[] => {
  const o = v as { name?: unknown } | undefined;
  return o && typeof o === 'object' && typeof o.name === 'string' ? [o.name] : [];
};

export class Knowledge {
  readonly chunks: Chunk[];
  readonly things: Thing[] = [];
  private readonly terms = new Map<string, Term[]>();
  private readonly postings = new Map<string, Map<number, number>>();
  private readonly lengths: number[] = [];
  /** Each piece's words in a row, to see "chapter 14" as one thing. */
  private readonly rows: string[] = [];
  private readonly mentions = new Map<string, Set<number>>();
  /** How many different things each piece names: a fact about one item says more about it than a whole bag does. */
  private readonly width: number[] = [];
  private readonly average: number;

  constructor(readonly sources: SourceText[]) {
    this.chunks = sources.flatMap(chunksOf);
    for (const s of sources) if (/^data\/\w+\.yaml$/.test(s.file)) this.addThings(s);
    this.addNicknames();
    for (const list of this.terms.values()) list.sort((a, b) => b.tokens.length - a.tokens.length);
    this.chunks.forEach((chunk, i) => {
      const title = words(chunk.title);
      // "Blood Stone + Hero's Circlet = Bloody Crown" is a recipe without the word.
      if (chunk.kind === 'fact' && /\w \+ [^=]+ = \w/.test(chunk.text)) title.push('recipe');
      const all = [...words(chunk.text), ...title, ...title];
      this.lengths.push(all.length);
      this.rows.push(` ${words(`${chunk.title} ${chunk.text}`).join(' ')} `);
      for (const w of all) {
        const at = this.postings.get(w) ?? new Map<number, number>();
        at.set(i, (at.get(i) ?? 0) + 1);
        this.postings.set(w, at);
      }
      const { keys } = this.named(`${chunk.title} . ${chunk.text}`, true);
      this.width.push(keys.size);
      for (const key of keys) {
        const at = this.mentions.get(key) ?? new Set<number>();
        at.add(i);
        this.mentions.set(key, at);
      }
    });
    this.average = this.lengths.reduce((a, b) => a + b, 0) / Math.max(1, this.lengths.length);
  }

  private addThings({ file, text }: SourceText) {
    const category = file.slice(5, -5);
    const data: unknown = parse(text);
    if (!Array.isArray(data)) return;
    const own = new Map(this.chunks.filter((c) => c.file === file && c.id).map((c) => [c.id!, c]));
    for (const e of data as Entry[]) {
      const chunk = own.get(e.id);
      if (!chunk || !e.name) continue;
      const thing: Thing = { category, id: e.id, name: e.name, chunk };
      this.things.push(thing);
      const list = (key: string) => (Array.isArray(e[key]) ? (e[key] as unknown[]) : []);
      const names = [e.name, e.id, ...list('aliases'), ...list('old_ids')].map(String);
      // "Advanced Magic: Blizzard" is called Blizzard; "[Spirit] Burn Inflict" keeps its full name only.
      const short = e.name.match(/: (.+)$/)?.[1];
      if (short) names.push(short);
      // "Eternal Red Moon" without the "Rose".
      const hero = category === 'skins' && typeof e.hero === 'string' ? e.name.replace(new RegExp(`\\b${e.hero.replaceAll('_', ' ')}\\b`, 'i'), '').trim() : '';
      if (hero.includes(' ') && hero !== e.name) names.push(hero);
      // A skill, its skin or its artifact is looked up at the hero, pet or weapon that has it.
      const parts = [...named(e.skill), ...named(e.artifact), ...list('skills').flatMap(named), ...list('attacks').flatMap(named), ...list('skill_links').flatMap(named)];
      for (const n of [...names, ...parts]) this.addTerm(n, thing);
    }
  }

  /** `Nickname: Instant Freeze = "IF", "Inst".` in the notes; one nickname may mean two things. */
  private addNicknames() {
    for (const [short, long] of Object.entries(SHORT)) for (const t of this.term(long)?.things ?? []) this.addTerm(short, t);
    for (const c of this.chunks) {
      const [, of, list] = c.text.match(/^Nickname: ([^=]+?)(?: \([^)]*\))? = ((?:"[^"]+"(?:, )?)+)/) ?? [];
      if (!of || !list) continue;
      const things = this.things.filter((t) => t.name === of);
      for (const [, nickname] of list.matchAll(/"([^"]+)"/g)) if (nickname !== 'IF') for (const t of things) this.addTerm(nickname!, t);
    }
  }

  private addTerm(name: string, thing: Thing) {
    const tokens = words(name);
    if (!tokens.length) return;
    const list = this.terms.get(tokens[0]!) ?? [];
    let term = list.find((t) => t.tokens.join(' ') === tokens.join(' '));
    if (!term) list.push((term = { tokens, things: new Set() }));
    term.things.add(thing);
    this.terms.set(tokens[0]!, list);
  }

  /** The names in a text, longest first, so "Red Dragon" isn't also "Dragon". */
  private named(text: string, running: boolean): { keys: Set<string>; things: Set<Thing>; used: Set<number> } {
    const raw = text.replace(/['’`]/g, '').match(/[\p{L}\p{N}★]+/gu) ?? [];
    const tokens = raw.map((w) => stem(w.toLowerCase()));
    const out = { keys: new Set<string>(), things: new Set<Thing>(), used: new Set<number>() };
    for (let i = 0; i < tokens.length; i++) {
      const hit = this.terms.get(tokens[i]!)?.find((t) => t.tokens.every((w, k) => tokens[i + k] === w));
      // "Staves" is every staff there is: a word, not a thing.
      if (!hit || (hit.tokens.length === 1 && hit.things.size > 3)) continue;
      if (running && hit.tokens.length === 1 && PLAIN.has(tokens[i]!) && !/^\p{Lu}/u.test(raw[i]!)) continue;
      for (const t of hit.things) {
        out.keys.add(`${t.category}/${t.id}`);
        out.things.add(t);
      }
      for (let k = 0; k < hit.tokens.length; k++) out.used.add(i + k);
      i += hit.tokens.length - 1;
    }
    return out;
  }

  private partlyNamed(rest: string[], tokens: string[]): Thing[] {
    const few = (fits: Thing[]) => (fits.length <= 3 ? fits : []);
    const one = rest.flatMap((w) => (w.length < 4 || PLAIN.has(w) || (this.postings.get(w)?.size ?? 0) > 150 ? [] : few(this.things.filter((t) => words(t.name).includes(w)))));
    // "Vitality staff", "the Cecilia reindeer skin": two words of a name in any order, one of them not in a name found already.
    const said = new Set(tokens.filter((w) => !STOP.has(w)));
    const two = few(this.things.filter((t) => {
      const own = words(t.name).filter((w) => said.has(w));
      return own.length > 1 && own.some((w) => rest.includes(w));
    }));
    return [...one, ...two];
  }

  private term(name: string): Term | undefined {
    const tokens = words(name);
    return this.terms.get(tokens[0] ?? '')?.find((t) => t.tokens.join(' ') === tokens.join(' '));
  }

  /** Writes out the short forms that aren't the name of one thing. "Zerk" is the Berserk Potion and Berserk itself: it keeps both. */
  private longForms(question: string): string {
    let q = ` ${question.replace(INSTANT_FREEZE, 'instant freeze').replace(/['’`]/g, '').replace(/[?!,;:()"/]|\.(?!\d)/g, ' ')} `;
    for (const [short, long] of Object.entries(SHORT)) {
      if (!this.term(long)) q = q.replace(new RegExp(` ${short}s?(?= )`, 'gi'), this.term(short) ? ` $& ${long}` : ` ${long}`);
    }
    return q.trim();
  }

  private correct(question: string): { text: string; readAs: [string, string][] } {
    const readAs: [string, string][] = [];
    const names = new Set([...this.terms.values()].flat().flatMap((t) => t.tokens));
    const text = question.replace(/[\p{L}]{4,}/gu, (w) => {
      const s = stem(w.toLowerCase());
      if (this.postings.has(s) || names.has(s) || STOP.has(w.toLowerCase())) return w;
      const limit = s.length >= 7 ? 2 : 1;
      let best: string | undefined;
      let least = limit + 1;
      // Words of names first, then any word of the sources.
      for (const pool of [names, this.postings.keys()]) {
        for (const c of pool) {
          if (c.length < 4 || c[0] !== s[0]) continue;
          const d = distance(s, c);
          if (d < least) [best, least] = [c, d];
        }
        if (best || s.length < 6) break;
      }
      if (!best) return w;
      readAs.push([w, best]);
      return best;
    });
    return { text, readAs };
  }

  /** The things a typed message names, without guessing at misspellings: most messages aren't about the game. */
  thingsIn(text: string): Thing[] {
    return [...this.named(this.longForms(text), true).things];
  }

  /** A question in two halves ("does X stack and when does Y start") leads with the best pieces for each half. */
  ask(question: string): Answer {
    const whole = this.answer(question);
    const halves = question.split(/[?;]\s+|,\s+|\s+and\s+(?=(?:how|what|when|where|why|who|which|is|are|do|does|can|will)\b)/i).filter((h) => words(h).filter((w) => !STOP.has(w)).length > 1);
    if (halves.length < 2) return whole;
    const first = new Map<Chunk, number>();
    const rank = new Map(whole.all.map((f) => [f.chunk, f.score]));
    for (const half of halves.slice(0, 3)) {
      const best = this.answer(half)
        .all.filter((f) => f.chunk.id === undefined && !BACKGROUND.includes(f.chunk.kind))
        .slice(0, 40)
        .map((f) => ({ chunk: f.chunk, score: f.score + (rank.get(f.chunk) ?? 0) / 2 }))
        .sort((a, b) => b.score - a.score);
      best.filter((f) => !first.has(f.chunk)).slice(0, 3).forEach((f, i) => first.set(f.chunk, 1000 - i));
    }
    const all = [...[...first].map(([chunk, score]) => ({ chunk, score })), ...whole.all.filter((f) => !first.has(f.chunk))].sort((a, b) => b.score - a.score);
    return { ...whole, all };
  }

  private answer(question: string): Answer {
    const { text, readAs } = this.correct(this.longForms(question));
    const { things, used } = this.named(text, false);
    const tokens = words(text);
    // "Rebecca skin" asks for the skins of Rebecca.
    if (tokens.includes('skin')) for (const t of [...things]) if (t.category === 'heroes') for (const s of this.things) if (s.category === 'skins' && s.chunk.text.includes(`hero: ${t.id}\n`)) things.add(s);
    const rest = tokens.filter((t, i) => !used.has(i) && !STOP.has(t));
    const scores = new Map<number, number>();
    const give = (i: number, n: number) => scores.set(i, (scores.get(i) ?? 0) + n);

    const searchWords = new Map<string, number>();
    for (const t of tokens) if (!STOP.has(t)) searchWords.set(t, rest.includes(t) ? 1.6 : 0.5);
    for (const t of rest) for (const group of SAME) if (group.map(stem).includes(t)) for (const s of group) if (!searchWords.has(stem(s))) searchWords.set(stem(s), 0.6);
    for (const [word, weight] of searchWords) {
      const at = this.postings.get(word);
      if (!at) continue;
      const rarity = Math.log(1 + (this.chunks.length - at.size + 0.5) / (at.size + 0.5));
      for (const [i, n] of at) give(i, (weight * rarity * n * 2.2) / (n + 1.2 * (0.35 + (0.65 * this.lengths[i]!) / this.average)));
    }
    // Two entries with the same name (the item and the gear Wooden Shield) count as one thing asked for.
    const byName = new Map<string, Set<number>>();
    for (const t of things) {
      const at = byName.get(t.name) ?? new Set<number>();
      for (const i of this.mentions.get(`${t.category}/${t.id}`) ?? []) at.add(i);
      byName.set(t.name, at);
    }
    for (const at of byName.values()) for (const i of at) give(i, 8 + 6 / Math.max(1, this.width[i]! - byName.size + 1));
    // A piece with every word of the question beats one that repeats a single word.
    const asked = rest.map((t) => new Set([t, ...SAME.filter((g) => g.map(stem).includes(t)).flat().map(stem)]));
    if (asked.length) for (const i of scores.keys()) give(i, (8 * asked.filter((set) => [...set].some((w) => this.postings.get(w)?.has(i))).length) / asked.length);
    // "Do auras give coins": the entries of the kind asked for.
    const kinds = new Set(this.things.filter((t) => tokens.includes(stem(t.category.split('_').at(-1)!).replace('oe', 'o'))).map((t) => t.category));
    const others = rest.filter((t) => !kinds.has(`${t}s`) && !kinds.has(`${t}es`));
    for (const t of this.things) {
      if (!kinds.has(t.category)) continue;
      const i = this.chunks.indexOf(t.chunk);
      const hits = others.filter((w) => this.postings.get(w)?.has(i)).length;
      if (hits) give(i, (20 * hits) / others.length);
    }
    // "Is my Smite Mythic": what the owner has and did.
    if (OWN.test(question)) this.chunks.forEach((c, i) => scores.has(i) && /^(?:Yara(?:'s| owns?| has| had| won| lost| beat)\b|On Yara's)/.test(c.text) && give(i, things.size ? 18 : 6));
    // Of two facts that fit as well, the newer one.
    for (const i of scores.keys()) if (this.chunks[i]!.kind === 'fact') give(i, Math.min(2, Math.max(0, (Date.parse(this.chunks[i]!.date) - FIRST_DAY) / 864e5 / 12)));
    const pairs = tokens.slice(1).flatMap((t, i) => (used.has(i) || used.has(i + 1) || STOP.has(t) || STOP.has(tokens[i]!) ? [] : [` ${tokens[i]} ${t} `]));
    for (const i of pairs.length ? scores.keys() : []) for (const pair of pairs) if (this.rows[i]!.includes(pair)) give(i, 5);
    for (const t of things) give(this.chunks.indexOf(t.chunk), 50);
    // What's no longer true explains an answer, so it comes after the answer.
    for (const [i, s] of scores) if (this.chunks[i]!.sure === 'replaced') scores.set(i, s * 0.75);
    const wanted = byName.size;
    const all = [...scores]
      .filter(([i, s]) => s > 2.5 && !this.chunks[i]!.heading && (!wanted || [...byName.values()].some((at) => at.has(i)) || s > 14))
      .map(([i, score]) => ({ chunk: this.chunks[i]!, score }))
      .sort((a, b) => b.score - a.score || b.chunk.date.localeCompare(a.chunk.date));
    // "The wolf pet": part of a name opens the entries it fits, when they are few.
    for (const t of this.partlyNamed(rest, tokens)) things.add(t);
    return { question, readAs, things: [...things], words: new Set(rest), specific: rest.length > 0, all };
  }
}

export const loadKnowledge = (root: string, options?: { withPrivate?: boolean }) => new Knowledge(readSources(root, options));

/** Lines of an entry that say nothing about the game. */
const NOT_GAME = /^\s*(image|image_size|icon|turned_images|effects_status|role|old_ids):|^\s*value_unknown: false/;
export const card = (chunk: Chunk) => chunk.text.split('\n').filter((l) => !NOT_GAME.test(l) && !/^\s*#\s*-{5,}/.test(l)).join('\n');

/** The surest kinds of fact, in the order they're shown. */
export const ORDER = Object.keys(SURE) as Sure[];
/** Shown only as a list of places unless asked for: they say where a fact came from or repeat it. */
export const BACKGROUND: Kind[] = ['code', 'log', 'forum', 'build'];
