/**
 * Looks for the best build of one arena league, on its own CPU core (started by builds.ts): league, minutes, first seed.
 *
 * It keeps a group of builds that all fight each other. Again and again it takes one (or starts from nothing), changes its
 * hero, gear, pets, links, blessings or skins, lets Optimize pick and place the items against the group, and keeps the result when it does
 * better than the group's weakest. Beating a strong build counts for more than beating a weak one, so the group gets
 * harder to beat as it goes. The leagues look at each other's groups now and then. State: out/<league>.json.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { type ArenaEntry, type Limits, type Placement, SKIN_SLOTS, arenaRules, blessingChoices, blessingOf, entryIssues, fromArenaBuild, gearIds, keepSetup, limitsOf, linkChoices, loadoutOf, mythicPieces, profileOf, sameShare, sideOf, skinChoices } from '../../src/engine/arena/league';
import { bestSlots } from '../../src/engine/enhanced';
import { realismOf } from '../../src/engine/arena/realism';
import { ratingsOf } from '../../src/engine/arena/groups';
import { winShare } from '../../src/engine/arena/puzzle';
import type { Gear } from '../../src/engine/loader';
import { optimize, shopItemsFor } from '../../src/engine/optimize';
import { fromStrongBuild, scatter } from '../../src/engine/placement/puzzle';
import { opponentOf } from '../../src/engine/placement/score';
import { Rng } from '../../src/engine/rng';

const [league, minutes, seed] = [process.argv[2]!, Number(process.argv[3] ?? 5), process.argv[4] ?? String(Date.now())];
const { data } = loadGameDataFromDir(join(import.meta.dirname, '..', '..', 'data'));
const limits = limitsOf(data, league)!;
const out = join(import.meta.dirname, 'out');
mkdirSync(out, { recursive: true });
const fileOf = (l: string) => join(out, `${l}.json`);

/** Builds in the group, and how many of them may play the same hero. */
const GROUP = 16;
const PER_HERO = 3;
/** Builds less realistic than this aren't worth a try. */
const LEAST_REAL = 0.6;
/** Fights per pair in the group: hundreds for every build, against all of it. */
const FIGHTS = 20;
/** Fights every change to a build is judged by, over all its opponents (the owner, 2026-12-30: "make it 100", so Optimize doesn't fit a build to a few lucky fights). */
const CHANGE_FIGHTS = 100;

/** Changes of blessings and skins tried per build, and the fights each is judged by. */
const SETUP_TRIES = 8;
const SETUP_FIGHTS = 100;
/** The same for every single blessing and skin, where only the big differences matter. */
const TRY_FIGHTS = 50;

interface Member {
  id: number;
  entry: ArenaEntry;
}
interface State {
  next: number;
  tried: number;
  members: Member[];
  /** "a|b" → share a won against b. */
  wins: Record<string, number>;
}

const rng = new Rng(`arena-search|${league}|${seed}`);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const side = (e: ArenaEntry) => sideOf(data, limits, e);
const share = (a: ArenaEntry, b: ArenaEntry, fights = FIGHTS, base = 5000) => winShare(data, loadoutOf(data, side(a)), side(a), side(b), fights, base);

/** Pets every build brings (arena_leagues.yaml, `simulator_pets`), first. */
const ALWAYS = arenaRules(data).simulator_pets;
const always = (pets: readonly string[]) => [...ALWAYS, ...pets.filter((p) => !ALWAYS.includes(p))];

/** The blessings and skins that still fit, and drawn ones in the empty slots: there's no reason to leave one empty. */
function fillSetup(l: Limits, e: Pick<ArenaEntry, 'hero' | 'blessings' | 'skins'>): Pick<ArenaEntry, 'blessings' | 'skins'> {
  const kept = keepSetup(data, l, e);
  const [blessings, skins] = [[...kept.blessings!], [...kept.skins!]];
  const some = blessingChoices(data, e.hero).filter((b) => blessingOf(data, l, b.id));
  while (blessings.length < l.blessings) {
    const own = some.filter((b) => b.kind !== 'common' && !(b.kind === 'unique' && blessings.includes(b.id)));
    blessings.push((rng.next() < 0.5 && rng.pick(own)?.id) || rng.pick(some.filter((b) => b.kind === 'common'))!.id);
  }
  const free = skinChoices(data, e.hero).filter((s) => s.status !== 'shop' || s.shop_coins).map((s) => s.id);
  for (const s of rng.sample(free, free.length)) if (skins.length < SKIN_SLOTS && !skins.includes(s)) skins.push(s);
  return { blessings, skins };
}
/** One or two blessings or a skin swapped. */
function otherSetup(e: ArenaEntry): ArenaEntry {
  const [blessings, skins] = [[...(e.blessings ?? [])], [...(e.skins ?? [])]];
  if (rng.next() < 0.25) skins.splice(rng.int(Math.max(1, skins.length)), 1);
  else for (let n = 1 + rng.int(2); n > 0; n--) blessings.splice(rng.int(Math.max(1, blessings.length)), 1);
  return { ...e, ...fillSetup(limits, { hero: e.hero, blessings, skins }) };
}

/** Refits an entry to this league: fewer Mythic pieces, locked links and pets over the points out, items sold until it isn't pure fantasy. */
function refit(e: ArenaEntry, l: Limits = limits): ArenaEntry | null {
  const links = linkChoices(data, l, e.hero);
  const cur: ArenaEntry = { ...e, mythic: [], links: e.links.filter((x) => links.skills.includes(x)).slice(0, links.open), pets: [...e.pets] };
  const worn = [...new Set(gearIds(cur.gear))];
  // The same piece twice takes two places.
  for (const g of [...e.mythic.filter((x) => worn.includes(x)), ...rng.sample(worn, worn.length)]) if (!cur.mythic.includes(g) && mythicPieces({ ...cur, mythic: [...cur.mythic, g] }) <= (l.mythic ?? 0)) cur.mythic.push(g);
  Object.assign(cur, fillSetup(l, cur));
  cur.pets = always(cur.pets);
  delete cur.slots; // picked again at the end
  const points = () => sum(cur.pets.map((id) => petCost(l, id)));
  while (cur.pets.length > 3 || points() > data.config!.pets.activation_points) cur.pets.splice(ALWAYS.length + rng.int(cur.pets.length - ALWAYS.length), 1);
  const shop = new Set(shopItemsFor(data, loadoutOf(data, sideOf(data, l, { ...cur, placements: [] }))).map((i) => i.id));
  const gear = gearIds(cur.gear);
  const items = cur.placements.filter((p) => !data.gear.has(p.item) && shop.has(p.item));
  while (items.length && realismOf(data, l, { ...cur, placements: items }).realism < LEAST_REAL) items.splice(rng.int(items.length), 1);
  // Where it is if that still fits, else shaken up again (Optimize sorts it out).
  const kept = cur.placements.filter((p) => gear.includes(p.item) || items.includes(p));
  const missing = gear.filter((g, i) => kept.filter((p) => p.item === g).length < gear.slice(0, i + 1).filter((x) => x === g).length);
  cur.placements = kept.map((p, i) => ({ ...p, id: `p${i + 1}` }));
  if (!missing.length && !entryIssues(data, l, cur).length) return cur;
  const profile = profileOf(data, l, cur);
  for (let n = items.length; n >= 0; n--) {
    const all: Placement[] = [...gear, ...items.slice(0, n).map((p) => p.item)].map((item, i) => ({ id: `p${i + 1}`, item, x: 0, y: 0, rotation: 0, supply: false }));
    if (sum(all.map((p) => (data.items.get(p.item) ?? data.gear.get(p.item))!.shape!.length)) > 46) continue;
    const placed = scatter(data, profile, { hero: cur.hero, placements: [] }, all, rng);
    if (placed) {
      const next = { ...cur, placements: placed };
      return entryIssues(data, l, next).length ? null : next;
    }
  }
  return null;
}

const petCost = (l: Limits, id: string) => {
  const p = data.pets.get(id)!;
  return Math.max(0, p.activation_cost + sum(p.star_effects.filter((s) => s.stars <= l.pet(id)).map((s) => s.activation_cost_delta ?? 0)));
};
/** Shop pets that do something for a build's realism. */
const shopPets = [data.config!.shop!.merge_coins.pet, data.config!.shop!.merged_shop.pet];
const fighters = [...data.pets.values()].filter((p) => p.role !== 'economy' && !p.ignored).map((p) => p.id);
const gearOf = (slot: Gear['slot']) => [...data.gear.values()].filter((g) => g.slot === slot && g.shape);
/** S-rank pieces three times out of four. */
const drawGear = (slot: Gear['slot'], not: string[] = []) => {
  // Now and then the same ring or glove twice.
  const twice = (slot === 'ring' || slot === 'glove') && rng.next() < 0.15;
  const all = gearOf(slot).filter((g) => twice || !not.includes(g.id));
  const s = all.filter((g) => g.s_rank);
  return rng.pick(s.length && rng.next() < 0.75 ? s : all)!.id;
};
/** With shop pets in place of some of its own, whatever the points allow. */
const withShopPets = (own: readonly string[], keep: number): string[] => {
  const got = [...shopPets.filter((p) => !own.includes(p)).slice(0, 3 - keep), ...own.filter((p) => shopPets.includes(p)), ...rng.sample(own.filter((p) => !shopPets.includes(p)), keep)].slice(0, 3);
  while (sum(got.map((p) => petCost(limits, p))) > data.config!.pets.activation_points) got.pop();
  return got;
};
function drawPets(): string[] {
  const got: string[] = [];
  let points = data.config!.pets.activation_points;
  for (const p of [...rng.sample(shopPets, rng.int(3)), ...rng.sample(fighters, fighters.length)]) {
    const c = petCost(limits, p);
    if (c <= points && got.length < 3) {
      got.push(p);
      points -= c;
    }
  }
  return got;
}
const drawLinks = (hero: string) => {
  const l = linkChoices(data, limits, hero);
  return rng.sample(l.skills, Math.min(l.open, l.skills.length));
};

/** A build from nothing, round a few items that share a status or tag. */
function fresh(): ArenaEntry | null {
  const hero = rng.pick([...data.heroes.keys()])!;
  const [r1, g1] = [drawGear('ring'), drawGear('glove')];
  const e: ArenaEntry = { hero, gear: { weapon: drawGear('weapon'), shield: drawGear('shield'), rings: [r1, drawGear('ring', [r1])], gloves: [g1, drawGear('glove', [g1])] }, mythic: [], pets: drawPets(), links: drawLinks(hero), placements: [] };
  const shop = shopItemsFor(data, loadoutOf(data, side(e)));
  const about = rng.pick([...data.statuses.keys()])!;
  const themed = shop.filter((i) => JSON.stringify(i.effects).includes(`"${about}"`));
  const items = [...rng.sample(themed, Math.min(6, themed.length)), ...rng.sample(shop, 4)];
  return refit({ ...e, placements: items.map((i) => ({ id: '', item: i.id, x: 0, y: 0, rotation: 0, supply: false })) });
}

function changed(from: ArenaEntry): ArenaEntry | null {
  const e = structuredClone(from);
  const swap = (id: string | null, to: string) => {
    const p = e.placements.find((x) => x.item === id);
    if (p) p.item = to;
  };
  // Now and then only the items change.
  for (let n = rng.int(4); n > 0; n--) {
    const what = rng.pick(['hero', 'weapon', 'shield', 'ring', 'glove', 'pets', 'links', 'links', 'mythic', 'pets'])!;
    if (what === 'hero') {
      const same = [...data.heroes.values()].filter((h) => h.id !== e.hero && (rng.next() < 0.3 || h.class === data.heroes.get(e.hero)!.class));
      e.hero = rng.pick(same)!.id;
      e.links = drawLinks(e.hero);
    } else if (what === 'weapon' || what === 'shield') {
      const to = drawGear(what, e.gear[what] ? [e.gear[what]!] : []);
      swap(e.gear[what], to);
      e.gear[what] = to;
    } else if (what === 'ring' || what === 'glove') {
      const list = what === 'ring' ? e.gear.rings : e.gear.gloves;
      const k = rng.int(2);
      const to = drawGear(what, list);
      swap(list[k] ?? null, to);
      list[k] = to;
    } else if (what === 'pets') e.pets = rng.next() < 0.4 ? withShopPets(e.pets, 1 + rng.int(2)) : drawPets();
    else if (what === 'links') e.links = drawLinks(e.hero);
    else e.mythic = [];
  }
  e.gear.rings = e.gear.rings.filter(Boolean);
  e.gear.gloves = e.gear.gloves.filter(Boolean);
  if (rng.next() < 0.3) e.mythic = rng.sample(gearIds(e.gear), gearIds(e.gear).length);
  return refit(e);
}

/** Each member's rating, the same as in the league (src/engine/arena/groups.ts). */
function strengths(s: State): Map<number, number> {
  const ids = s.members.map((m) => m.id);
  const at = ratingsOf(ids.map((a) => ids.map((b) => (a === b ? 0.5 : s.wins[`${a}|${b}`]!))), s.members.map((m) => realismOf(data, limits, m.entry).realism));
  return new Map(ids.map((id, i) => [id, at[i]!]));
}

function add(s: State, entry: ArenaEntry): void {
  const id = s.next++;
  for (const m of s.members) {
    const w = share(entry, m.entry);
    s.wins[`${id}|${m.id}`] = w;
    s.wins[`${m.id}|${id}`] = 1 - w;
  }
  s.members.push({ id, entry });
  trim(s);
}

function trim(s: State): void {
  for (;;) {
    const at = strengths(s);
    const order = [...s.members].sort((a, b) => at.get(b.id)! - at.get(a.id)!);
    // Two of a kind: the weaker one goes. Then heroes with too many, then the weakest; the best counter to the best build stays.
    const twin = order.find((m, i) => order.slice(0, i).some((o) => sameShare(data, m.entry, o.entry) >= 0.7));
    const many = order.find((m, i) => order.slice(0, i).filter((o) => o.entry.hero === m.entry.hero).length >= PER_HERO);
    const best = order[0]!;
    const counter = order.slice(1).sort((a, b) => s.wins[`${b.id}|${best.id}`]! - s.wins[`${a.id}|${best.id}`]!)[0];
    const weakest = order.length > GROUP ? [...order].reverse().find((m) => m !== counter) : undefined;
    const go = twin ?? many ?? weakest;
    if (!go) {
      s.members = order;
      return;
    }
    s.members = s.members.filter((m) => m !== go);
    for (const k of Object.keys(s.wins)) if (k.split('|').includes(String(go.id))) delete s.wins[k];
  }
}

/** How a build does against a few others, the first counting double, times its realism; -1 when it can't be played. */
const rate = (x: ArenaEntry, foes: readonly Member[], fights = SETUP_FIGHTS) =>
  entryIssues(data, limits, x).length ? -1 : sum(foes.map((m, i) => (i ? 1 : 2) * share(x, m.entry, 2 * Math.ceil(fights / foes.length / 2), 7000))) * realismOf(data, limits, x).realism;

/** Other blessings and skins, one or two at a time. */
function swapSetups(e: ArenaEntry, foes: readonly Member[]): ArenaEntry {
  let now = rate(e, foes);
  for (let k = 0; k < SETUP_TRIES; k++) {
    const other = otherSetup(e);
    const got = rate(other, foes);
    if (got > now) [e, now] = [other, got];
  }
  return e;
}

/** The same build with the blessings and skins that suit it: every one is tried by itself, the best go together, then a few swaps. */
function bestSetup(e: ArenaEntry, foes: readonly Member[]): ArenaEntry {
  const bare = { ...e, blessings: [], skins: [] };
  const base = rate(bare, foes, TRY_FIGHTS);
  const gains = (ids: string[], of: (id: string) => ArenaEntry, n = 1) => ids.map((id) => ({ id, gain: (rate(of(id), foes, TRY_FIGHTS) - base) / n })).sort((a, b) => b.gain - a.gain);
  const all = blessingChoices(data, e.hero).filter((b) => blessingOf(data, limits, b.id));
  // As often as they fit, so a small bonus shows over the luck of the fights.
  const many = gains(all.filter((b) => b.kind !== 'unique').map((b) => b.id), (id) => ({ ...bare, blessings: Array.from({ length: limits.blessings }, () => id) }), limits.blessings);
  const own = gains(all.filter((b) => b.kind === 'unique').map((b) => b.id), (id) => ({ ...bare, blessings: [id] }));
  const skins = gains(skinChoices(data, e.hero).filter((s) => s.status !== 'shop' || s.shop_coins).map((s) => s.id), (id) => ({ ...bare, skins: [id] })).slice(0, SKIN_SLOTS).map((s) => s.id);
  const sets = [0, 1, 2].map((n) => {
    const uniques = own.slice(0, n).map((b) => b.id);
    return { ...bare, skins, blessings: [...uniques, ...Array.from({ length: limits.blessings - uniques.length }, (_, i) => many[i % 2 && many[1]!.gain > 0.5 * many[0]!.gain ? 1 : 0]!.id)] };
  });
  const best = sets.map((s) => ({ s, at: rate(s, foes) })).sort((a, b) => b.at - a.at)[0]!.s;
  return swapSetups(best, foes);
}

/** Optimize picks and places the items against the best build and a few others. */
function improve(e: ArenaEntry, s: State, iterations: number): { entry: ArenaEntry; win: number } {
  const [first, ...rest] = s.members;
  const foes = [first!, ...rng.sample(rest, Math.min(4, rest.length))];
  const me = side(e);
  // How far it may stray from what the shop gives: the ratings decide later whether that paid off.
  const floor = Math.min(realismOf(data, limits, e).realism, rng.pick([1, 1, 0.85, 0.7])!);
  const g = optimize(data, me.profile, me.layout, foes.map((m, i) => ({ name: `${m.id}`, weight: i ? 1 : 2, enemy: [opponentOf(profileOf(data, limits, m.entry), side(m.entry).layout)] })), {
    mode: 'arena', goal: 'win', seeds: Math.ceil(CHANGE_FIGHTS / foes.length), iterations, shieldWeight: 0, allowItemChanges: true, startingEquipment: false, valueBudget: Infinity, itemsAllowed: (items) => realismOf(data, limits, { ...e, placements: items.map((item) => ({ id: item, item, x: 0, y: 0, rotation: 0, supply: false })) }).realism >= floor, temperature: 6, seedBase: 1 + rng.int(1e6), searchSeed: rng.int(1e9),
  });
  let r = g.next();
  while (!r.done) r = g.next();
  let entry: ArenaEntry = { ...e, placements: r.value.best.placements.map((p, i) => ({ ...p, id: `p${i + 1}` })) };
  entry = swapSetups(entry, foes);
  // Venom's and Cecilia's slots, where they help most against the same builds.
  const pick = bestSlots(data, me.profile, side(entry).layout);
  let got = pick.next();
  while (!got.done) got = pick.next(got.value.map((slots) => sum(foes.map((m) => share({ ...entry, slots }, m.entry, 4, 8000)))));
  return { entry: got.value.length ? { ...entry, slots: got.value } : entry, win: r.value.best.winRate };
}

const read = (l: string): State | null => (existsSync(fileOf(l)) ? (JSON.parse(readFileSync(fileOf(l), 'utf8')) as State) : null);
const save = (s: State) => {
  writeFileSync(`${fileOf(league)}.tmp`, JSON.stringify(s));
  renameSync(`${fileOf(league)}.tmp`, fileOf(league));
};

const known = data.arena_builds.filter((b) => b.league === league && !b.any_coins).map(fromArenaBuild);
let state = read(league);
// A group from before a rule changed starts again from its own builds.
const before = state && state.members.some((m) => ALWAYS.some((p) => !m.entry.pets.includes(p))) ? state.members.map((m) => m.entry) : [];
if (!state || before.length) {
  state = { next: 1, tried: 0, members: [], wins: {} };
  // The builds there are already: this league's, or the placement puzzles' strong builds.
  const strong = data.strong_builds.map((b): ArenaEntry => ({ hero: b.hero, gear: b.gear, mythic: b.mythic ?? [], pets: (b.pets ?? []).map((p) => p.id), links: [], placements: fromStrongBuild(b).layout.placements }));
  for (const e of [...before, ...known, ...(known.length ? [] : strong)]) {
    const fit = refit(e);
    if (fit) add(state, fit);
  }
}
// Builds from before there were blessings and skins get theirs.
for (const m of [...state.members]) {
  if (known.some((k) => k.hero === m.entry.hero && !k.blessings && sameShare(data, k, m.entry) === 1)) {
    const foes = [...state.members].filter((o) => o !== m).slice(0, 5);
    add(state, { ...bestSetup(m.entry, foes) });
    save(state);
  }
}
// Every build once more with shop pets and one or two of its own: worth less in a fight, but more of the build gets finished.
for (const m of [...state.members].slice(0, 4)) {
  const own = m.entry.pets.filter((p) => !shopPets.includes(p));
  for (const pets of [...own.map((p) => [...shopPets, p]), ...shopPets.flatMap((s) => own.map((p) => [s, ...own.filter((x) => x !== p)]))]) {
    const e: ArenaEntry = { ...structuredClone(m.entry), pets };
    if (pets.length <= 3 && ALWAYS.every((p) => pets.includes(p)) && !entryIssues(data, limits, e).length) add(state, e);
  }
}
save(state);
const end = Date.now() + minutes * 60_000;
const started = Date.now();
let kept = 0;
while (Date.now() < end) {
  const at = rng.next();
  let start: ArenaEntry | null;
  if (at < 0.12) start = fresh();
  else if (at < 0.27) {
    const other = read(rng.pick(data.arena!.leagues.map((l) => l.id).filter((l) => l !== league))!);
    const m = other && rng.pick(other.members.slice(0, 6));
    start = m ? (rng.next() < 0.5 ? refit(m.entry) : changed(m.entry)) : fresh();
  } else {
    // The better ones more often.
    const m = state.members[Math.floor(rng.next() ** 2 * state.members.length)]!;
    start = changed(m.entry);
  }
  if (!start) continue;
  state.tried++;
  const got = improve(start, state, rng.next() < 0.2 ? 80 : 32);
  if (got.win < 0.4 || entryIssues(data, limits, got.entry).length) continue;
  const id = state.next;
  add(state, got.entry);
  if (state.members.some((m) => m.id === id)) kept++;
  save(state);
}
save(state);
const at = strengths(state);
console.log(`${league}: ${state.tried} builds tried, ${kept} kept in ${Math.round((Date.now() - started) / 60000)} min`);
for (const m of state.members) {
  console.log(`  ${(100 * at.get(m.id)!).toFixed(0)}%  ${m.entry.hero}  real ${(100 * realismOf(data, limits, m.entry).realism).toFixed(0)}%  ${gearIds(m.entry.gear).join(' ')}  | ${m.entry.pets.join(' ')} | ${m.entry.links.join(' ')}`);
}
