/**
 * `/builds` (owner, 2026-12-29: "Give me a method to view all the builds with some command in discord"): every arena league's
 * builds as a list, and one build with everything it takes and a link that opens it on the site. Only whoever asked sees it.
 */
import { ButtonStyle, ComponentType } from 'discord.js';
import { encodeLeagueBuild } from '../../src/engine/arena/code';
import { blessingText, type Limits, RANDOM, fromArenaBuild, guestRating, leagueList, leagueRatings, limitsOf, linkInfo } from '../../src/engine/arena/league';
import { shownRating } from '../../src/engine/arena/groups';
import { realismOf } from '../../src/engine/arena/realism';
import { buildName } from '../../src/engine/arena/puzzle';
import type { GameData } from '../../src/engine/loader';
import type { ArenaBuild } from '../../src/engine/model';
import type { Suggestion } from './commands';
import { escape } from './leaderboard';
import { puzzleUrl } from './puzzles';

export const BUILD_MENU = 'builds:';
const COLOR = 0xe5a84b;
/** Discord's limits: lines of a menu or suggestion list, letters in one of them. */
const MAX = 25;
const cut = (t: string, n = 100) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
const cap = (t: string) => t[0]!.toUpperCase() + t.slice(1);

interface Row {
  key: string;
  league: string;
  leagueName: string;
  b: ArenaBuild;
  /** Its place in the league from 1; 0 = the one that doesn't have to be realistic. */
  place: number;
  name: string;
  rating: number;
}

function rows(data: GameData): Row[] {
  return leagueList(data)
    .filter((l) => l.id !== RANDOM)
    .flatMap((l) => {
      const all = data.arena_builds.filter((b) => b.league === l.id);
      const inLeague = all.filter((b) => !b.any_coins);
      const ratings = leagueRatings(inLeague);
      return [...inLeague, ...all.filter((b) => b.any_coins)].map((b): Row => {
        const at = inLeague.indexOf(b);
        // Not its place: that changes when a build joins, and a menu in an old message must not open another build.
        return { key: cut([l.id, b.any_coins ? 'free' : 'coins', b.hero, b.name].join('|')), league: l.id, leagueName: l.name, b, place: at + 1, name: buildName(data, b), rating: shownRating(at < 0 ? guestRating(inLeague, b.wins ?? []) : ratings[at]!) };
      });
    });
}

const by = (r: Row) => (r.b.by ? `, by ${r.b.by}` : '');
const place = (r: Row) => (r.place ? `${r.place}. ` : 'Any items: ');

/** One list per league to pick a build from. */
const menus = (all: readonly Row[], shown?: Row) =>
  [...new Set(all.map((r) => r.league))].map((league) => {
    const mine = all.filter((r) => r.league === league).slice(0, MAX);
    return {
      type: ComponentType.ActionRow,
      components: [{
        type: ComponentType.StringSelect,
        custom_id: `${BUILD_MENU}${league}`,
        placeholder: `${mine[0]!.leagueName}: pick a build`,
        options: mine.map((r) => ({ label: cut(`${place(r)}${r.name}`), value: r.key, description: cut(`Rating ${r.rating}${by(r)}`), default: r === shown })),
      }],
    };
  });

/** Every build of every league, best first. `missing`: what was asked for and isn't there. */
export function buildList(data: GameData, missing = '') {
  const all = rows(data);
  const text = (r: Row) => `${place(r)}**${escape(r.name)}** ${r.rating}${escape(by(r))}`;
  return {
    content: missing ? "I don't know that build (any more). Pick one from the lists:" : all.length ? 'The number is the rating, up to 1000: beating strong builds counts more. Pick a build to see everything about it.' : 'There are no arena builds yet.',
    embeds: [...new Set(all.map((r) => r.leagueName))].map((name) => ({ title: name, color: COLOR, description: all.filter((r) => r.leagueName === name).map(text).join('\n').slice(0, 1900) })),
    components: menus(all),
  };
}

const count = (names: readonly string[]) => [...new Set(names)].map((n) => ({ n, k: names.filter((x) => x === n).length })).map(({ n, k }) => (k > 1 ? `${k}× ${n}` : n)).join(', ');

function specs(data: GameData, limits: Limits, r: Row, all: readonly Row[]): { name: string; value: string; inline?: boolean }[] {
  const { b } = r;
  const entry = fromArenaBuild(b);
  const real = realismOf(data, limits, entry, b.start);
  const gear = (id: string | null) => {
    const g = id && data.gear.get(id);
    if (!g) return null;
    const rarity = limits.mythic !== null && b.mythic.includes(g.id) ? 'mythic' : limits.rarity(g.id);
    const stars = g.artifact ? limits.artifact(g.id) : 0;
    return `${g.name} (${cap(rarity)}${stars ? `, artifact ${stars}★` : ''})`;
  };
  const item = (id: string) => data.items.get(id)?.name ?? id;
  const foes = all.filter((x) => x.league === r.league && x.place);
  return [
    { name: 'Hero', value: `${data.heroes.get(b.hero)!.name} ${limits.hero(b.hero)}★`, inline: true },
    { name: 'Rating', value: `${r.rating} of 1000`, inline: true },
    { name: 'Realism', value: `${Math.round(100 * real.realism)}% (a good player gets ${Math.round(100 * real.share)}% of it on average)`, inline: true },
    { name: 'Gear', value: [b.gear.weapon, b.gear.shield, ...b.gear.rings, ...b.gear.gloves].map(gear).filter(Boolean).join('\n') },
    { name: 'Pets', value: b.pets.map((p) => `${data.pets.get(p)?.name ?? p} ${limits.pet(p)}★`).join('\n') },
    { name: 'Skill links', value: b.links.map((l) => linkInfo(data, l)).map(({ name, hero, stars }) => `${name}${hero ? ` (${hero.name} ${stars}★)` : ''}`).join('\n') },
    { name: 'Skins', value: (b.skins ?? []).map((s) => `${data.skins.get(s)?.name ?? s} ${limits.skin(s)}★`).join('\n') },
    { name: 'Blessings', value: (b.blessings ?? []).map((x) => blessingText(data, limits, x)).join('\n') },
    { name: 'PvP auras', value: limits.auras.filter((a) => a.stars).map((a) => `${data.auras.get(a.id)?.name ?? a.id} ${a.stars}★`).join('\n') },
    { name: 'Start with', value: count((b.start ?? []).map(item)) },
    { name: 'Items in the bag', value: count(entry.placements.filter((p) => !data.gear.has(p.item)).map((p) => item(p.item)).sort()) },
    { name: 'Wins against', value: foes.flatMap((f, i) => (f.b === b || b.wins?.[i] === undefined ? [] : [`${escape(f.name)} ${Math.round(b.wins[i])}%`])).join('\n') },
  ]
    .filter((f) => f.value)
    .map((f) => ({ ...f, value: f.value.slice(0, 1024) }));
}

/** One build with everything it takes; null when there's no such build (any more). */
export function buildView(data: GameData, site: string, key: string) {
  const all = rows(data);
  const r = all.find((x) => x.key === key);
  if (!r) return null;
  const url = puzzleUrl(site, encodeLeagueBuild(r.league, fromArenaBuild(r.b)));
  return {
    content: '',
    embeds: [{ title: cut(r.name, 200), url, color: COLOR, description: escape(`${r.leagueName}, ${r.place ? `number ${r.place} of ${all.filter((x) => x.league === r.league && x.place).length}` : 'best with any items, realistic or not'}${by(r)}`), fields: specs(data, limitsOf(data, r.league)!, r, all) }],
    components: [{ type: ComponentType.ActionRow, components: [{ type: ComponentType.Button, style: ButtonStyle.Link, label: 'Open this build', url }] }, ...menus(all, r)],
  };
}

/** While typing: every word has to be in the league, hero, build or player. */
export function suggestBuilds(data: GameData, typed: string): Suggestion[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return rows(data)
    .map((r) => ({ name: cut(`${r.leagueName} ${place(r)}${r.name}, rating ${r.rating}${by(r)}`), value: r.key }))
    .filter((s) => words.every((w) => s.name.toLowerCase().includes(w)))
    .slice(0, MAX);
}
