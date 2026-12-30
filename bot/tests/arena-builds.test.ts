/** `/builds`: every arena build as a list, and one with its specs and a link (owner, 2026-12-29). */
import { describe, expect, it } from 'vitest';
import { decodeLeagueBuild } from '../../src/engine/arena/code';
import { fromArenaBuild, leagueRatings } from '../../src/engine/arena/league';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { puzzleSeedFromHash } from '../../src/engine/placement/code';
import { BUILD_MENU, buildList, buildView, suggestBuilds } from '../src/arena-builds';
import { loadConfig } from '../src/config';
import { Bot } from '../src/discord';
import { Store } from '../src/store';

const { data } = loadGameDataFromDir('data');
const cfg = loadConfig();
const SITE = cfg.site;
type Menu = { custom_id: string; options: { label: string; value: string; description: string; default: boolean }[] };
const menusOf = (v: { components: { components: unknown[] }[] }) => v.components.flatMap((c) => c.components as Menu[]).filter((c) => c.custom_id);
const master = data.arena_builds.filter((b) => b.league === 'master' && !b.any_coins);
const letters = (v: object) => JSON.stringify(v).length;

describe('/builds', () => {
  it('lists every build of every league, best first, to pick from', () => {
    const v = buildList(data);
    expect(v.embeds.map((e) => e.title)).toEqual(['Master', 'Diamond', 'Platinum']);
    expect(v.embeds[0]!.description.split('\n')).toHaveLength(data.arena_builds.filter((b) => b.league === 'master').length);
    expect(menusOf(v).flatMap((m) => m.options)).toHaveLength(data.arena_builds.length);
    expect(new Set(menusOf(v).flatMap((m) => m.options.map((o) => o.value))).size).toBe(data.arena_builds.length);
  });

  it("shows any of them with its specs and a link that opens exactly that build, within Discord's limits", () => {
    for (const { options } of menusOf(buildList(data)))
      for (const o of options) {
        const v = buildView(data, SITE, o.value)!;
        const e = v.embeds[0]!;
        const code = puzzleSeedFromHash(e.url.slice(e.url.indexOf('#')));
        const opened = decodeLeagueBuild(data, code!)!;
        const b = data.arena_builds.find((x) => x.league === opened.league && fromArenaBuild(x).placements.every((p, i) => JSON.stringify(p) === JSON.stringify(opened.entry.placements[i])))!;
        expect(e.title).toBe(`${data.heroes.get(b.hero)!.name}: ${b.name}`);
        expect(e.url.length).toBeLessThanOrEqual(512);
        expect(letters(e)).toBeLessThan(6000);
        expect(e.fields.every((f) => f.value.length > 0 && f.value.length <= 1024)).toBe(true);
        expect(v.components.length).toBeLessThanOrEqual(5);
        expect(menusOf(v).flatMap((m) => m.options.filter((x) => x.default))).toHaveLength(1);
      }
  });

  it('tells hero, realism, gear, pets, links, auras, start, items and what it wins against', () => {
    const b = master[0]!;
    const f = Object.fromEntries(buildView(data, SITE, menusOf(buildList(data))[0]!.options[0]!.value)!.embeds[0]!.fields.map((x) => [x.name, x.value]));
    expect(f.Hero).toBe(`${data.heroes.get(b.hero)!.name} 8★`);
    expect(f.Rating).toBe(`${Math.round(1000 * leagueRatings(master)[0]!)} of 1000`);
    expect(f.Achievable).toMatch(new RegExp(`^${Math.round(b.realism!)}% \\(costs \\d+ coins, up to \\d+ is fully achievable\\)$`));
    expect(f.Gear).toContain(`${data.gear.get(b.gear.weapon!)!.name} (Mythic`);
    expect(f.Pets).toContain(`${data.pets.get(b.pets[0]!)!.name} 5★`);
    expect(f['PvP auras']!.split('\n')).toHaveLength(2);
    expect(f['Wins against']!.split('\n')).toHaveLength(master.length - 1);
    for (const line of b.bag) {
      const item = data.items.get(line.split(' ')[0]!);
      if (item) expect(f['Items in the bag']).toContain(item.name);
    }
  });

  it("names the player who made it, and doesn't let the name format the message", () => {
    const own = { ...data, arena_builds: data.arena_builds.map((b) => (b === master[1] ? { ...b, by: 'Ana *the* best' } : b)) };
    const key = suggestBuilds(own, 'ana master')[0]!;
    expect(key.name).toMatch(/by Ana \*the\* best$/);
    expect(buildView(own, SITE, key.value)!.embeds[0]!.description).toContain('Ana \\*the\\* best');
    expect(buildView(data, SITE, 'nothing')).toBeNull();
  });

  it('finds builds while typing, in any order of words', () => {
    expect(suggestBuilds(data, '')).toHaveLength(25);
    const hero = data.heroes.get(master[0]!.hero)!.name;
    const got = suggestBuilds(data, `${hero.toLowerCase()} MASTER`);
    expect(got.length).toBeGreaterThan(0);
    expect(got.every((s) => s.name.startsWith('Master') && s.name.includes(hero) && s.value.length <= 100 && s.name.length <= 100)).toBe(true);
  });

  it('answers everyone in any channel, only to whoever asked, and a pick changes the same message', async () => {
    const bot = new Bot({ cfg, data, store: new Store(), client: {}, modChannelId: 'mod', log: () => {} } as never);
    const seen: { flags?: number; embeds: { title: string }[] }[] = [];
    const type = (build: string | null) => bot.onCommand({ commandName: 'builds', channelId: 'anywhere', options: { getString: () => build }, reply: async (m: never) => void seen.push(m) } as never);
    const key = menusOf(buildList(data))[0]!.options[0]!.value;
    await type(null);
    await type(key);
    await type('gone');
    expect(seen.map((m) => [m.flags, m.embeds.length])).toEqual([[64, 3], [64, 1], [64, 3]]);
    await bot.onSelect({ customId: `${BUILD_MENU}master`, values: [key], update: async (m: never) => void seen.push(m) } as never);
    expect(seen[3]!.embeds[0]!.title).toBe(seen[1]!.embeds[0]!.title);
    const list: unknown[][] = [];
    await bot.onAutocomplete({ commandName: 'builds', channelId: 'anywhere', options: { getFocused: () => ({ name: 'build', value: 'platinum' }) }, respond: async (l: never) => void list.push(l) } as never);
    expect(list[0]!.length).toBeGreaterThan(0);
  });
});
