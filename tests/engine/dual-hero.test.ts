/**
 * Double-up builds (user, 2026-12-12): some event modes play two heroes at once. Items of both classes are
 * allowed, both heroes' blessings add up, and both heroes' skills and skill links count; a skill link still
 * follows its own hero's class rule. Supply Ability is the bigger hero's, either class's supplies can be
 * brought, pets have 5 points, each hero wears one skin that fits them, the first hero gets one link slot at
 * 4★ and the second one at 8★ (all user, 2026-12-12; settings in config dual_hero).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { describe, expect, it } from 'vitest';
import { computeAccountStats } from '../../src/engine/accountStats';
import { heroSkillSources } from '../../src/engine/combat/skillSources';
import { activeLinks, buildBlessings, buildClasses, buildHeroNames, petActivationPoints, skinAvailable, skinWearers } from '../../src/engine/loadout';
import { shopItemsFor } from '../../src/engine/optimizer/arrange';
import { readBuild, writeBuild, SAVE_VERSION } from '../../src/engine/saves';
import { decodeBuildCode, encodeBuildCode } from '../../src/engine/saves/buildCode';
import { availableSupplies, supplySummary, validateLoadout } from '../../src/engine/validate';
import { combatData, combatLoadout } from '../combat-fixture';
import { makeData, makeLoadout, makeProfile } from '../helpers';

const PROFILE = `basic_stats: { hp: "4M", atk: "1M", initial_block: "1M" }
active_hero: alpha
heroes:
  - { id: alpha, stars: 6, blessings: { level: 5, equipped: [{ id: all_dmg, rarity: epic, value: 7 }] } }
  - { id: beta, stars: 4 }
  - { id: gamma, stars: 1, blessings: { level: 5, equipped: [{ id: all_dmg, rarity: epic, value: 8 }] } }
`;
const data = makeData();
const profile = makeProfile(data, PROFILE);
const lo = (layout: string, d = data, p = profile) => makeLoadout(d, p, layout);
const codes = (l: ReturnType<typeof lo>) => validateLoadout(l).map((i) => `${i.level}:${i.code}`);

describe('double-up builds: two heroes', () => {
  it('a second hero adds their class: its items are allowed', () => {
    const solo = lo('placements: [{ item: bow, x: 0, y: 0 }]');
    expect(codes(solo)).toEqual(['error:class_restriction']);
    const dual = lo('partner_hero: gamma\nplacements: [{ item: bow, x: 0, y: 0 }, { item: sword, x: 2, y: 0 }]');
    expect(dual.partner?.name).toBe('Gamma');
    expect(buildClasses(dual)).toEqual(['warrior', 'ranger']);
    expect(buildHeroNames(dual)).toBe('Alpha + Gamma');
    expect(codes(dual)).toEqual([]);
  });

  it('still rejects items of a third class, naming both heroes', () => {
    const d = makeData([{ path: 'items/wiz.yaml', text: '- { id: wand, name: Wand, rarity: common, tags: [tool], class_restriction: [wizard], footprint: "#", value: 1, source: manual, verified: true }' }]);
    const issues = validateLoadout(lo('partner_hero: gamma\nplacements: [{ item: wand, x: 0, y: 0 }]', d, makeProfile(d, PROFILE)));
    expect(issues.map((i) => i.message)).toEqual(['Wand is wizard only; this build plays Alpha (warrior) + Gamma (ranger).']);
  });

  it('ignores a second hero that is the main hero, and reports one not owned or unknown', () => {
    expect(lo('partner_hero: alpha\nplacements: []').partner).toBeNull();
    const notOwned = makeProfile(data, PROFILE.replace('  - { id: gamma, stars: 1, blessings: { level: 5, equipped: [{ id: all_dmg, rarity: epic, value: 8 }] } }\n', ''));
    expect(codes(lo('partner_hero: gamma\nplacements: []', data, notOwned))).toEqual(['error:hero_not_owned']);
    expect(codes(lo('partner_hero: nobody\nplacements: []'))).toEqual(['error:unknown_hero']);
  });

  it("both heroes' blessings add up", () => {
    const solo = computeAccountStats(data, profile, 'alpha').detailed.all_dmg_increase!;
    const dual = lo('partner_hero: gamma\nplacements: []');
    expect(buildBlessings(dual).map((b) => `${b.heroId}:${b.id}:${b.value}`)).toEqual(['alpha:all_dmg:7', 'gamma:all_dmg:8']);
    expect(computeAccountStats(data, profile, ['alpha', 'gamma']).detailed.all_dmg_increase).toBe(solo + 8);
  });

  it("either hero's exclusive items can be in the shop (config dual_hero.exclusive_items_in_shop)", () => {
    const layout = 'hero: gamma\npartner_hero: alpha\nplacements: [{ item: relic, x: 0, y: 0 }]';
    expect(codes(lo(layout))).toEqual([]);
    expect(codes(lo('hero: gamma\nplacements: [{ item: relic, x: 0, y: 0 }]'))).toContain('error:hero_exclusive_shop');
    const d = makeData();
    d.config!.dual_hero.exclusive_items_in_shop = 'main';
    expect(codes(lo(layout, d, makeProfile(d, PROFILE)))).toContain('error:hero_exclusive_shop');
  });

  it('the optimizer may buy items of both classes', () => {
    const ids = (l: ReturnType<typeof lo>) => shopItemsFor(data, l).map((i) => i.id);
    expect(ids(lo('placements: []'))).not.toContain('bow');
    expect(ids(lo('partner_hero: gamma\nplacements: []'))).toContain('bow');
  });
});

describe('double-up builds: starting equipment', () => {
  it("Supply Ability is the average of the two heroes', rounded up (config dual_hero.supply_ability)", () => {
    // Alpha: legendary 10 + 6★ = 16; Gamma: rare 5 + 1★ = 6.
    expect(supplySummary(lo('placements: []'))?.capacity).toBe(16);
    expect(supplySummary(lo('partner_hero: gamma\nplacements: []'))?.capacity).toBe(11);
    expect(supplySummary(lo('hero: gamma\npartner_hero: alpha\nplacements: []'))?.capacity).toBe(11);
    const d = makeData();
    const p = makeProfile(d, PROFILE);
    p.heroes.find((h) => h.id === 'gamma')!.stars = 2; // (16 + 7) / 2 = 11.5
    expect(supplySummary(lo('partner_hero: gamma\nplacements: []', d, p))?.capacity).toBe(12);
    p.heroes.find((h) => h.id === 'gamma')!.stars = 1;
    d.config!.dual_hero.supply_ability = 'max';
    expect(supplySummary(lo('partner_hero: gamma\nplacements: []', d, p))?.capacity).toBe(16);
    d.config!.dual_hero.supply_ability = 'sum';
    expect(supplySummary(lo('partner_hero: gamma\nplacements: []', d, p))?.capacity).toBe(22);
    d.config!.dual_hero.supply_ability = 'main';
    expect(supplySummary(lo('hero: gamma\npartner_hero: alpha\nplacements: []', d, p))?.capacity).toBe(6);
  });

  it("can bring either class's unlocked supplies (config dual_hero.supply_classes)", () => {
    const layout = 'partner_hero: gamma\nplacements: [{ item: bow, x: 0, y: 0, supply: true }]';
    expect(availableSupplies(lo('partner_hero: gamma\nplacements: []')).map((s) => s.item.id)).toContain('bow');
    expect(availableSupplies(lo('placements: []')).map((s) => s.item.id)).not.toContain('bow');
    expect(codes(lo(layout))).toEqual(['warning:supply_average']);
    const d = makeData();
    d.config!.dual_hero.supply_classes = 'main';
    expect(codes(lo(layout, d, makeProfile(d, PROFILE)))).toEqual(['error:supply_locked', 'warning:supply_average']);
  });
});

describe('double-up builds: pets and skins', () => {
  it('pet points come from config dual_hero.pet_activation_points', () => {
    const d = makeData();
    d.config!.dual_hero.pet_activation_points = 10;
    const p = makeProfile(d, PROFILE);
    expect(petActivationPoints(lo('placements: []', d, p))).toBe(d.config!.pets.activation_points);
    expect(petActivationPoints(lo('partner_hero: gamma\nplacements: []', d, p))).toBe(10);
  });

  it('a skin fits a hero as usual, and either hero can wear it', () => {
    const dual = lo('partner_hero: gamma\nplacements: []');
    expect(skinAvailable(dual, { classes: ['ranger'] })).toBe(true);
    expect(skinAvailable(dual, { heroes: ['alpha'] })).toBe(true);
    expect(skinAvailable(dual, { classes: ['wizard'] })).toBe(false);
    expect(skinAvailable(lo('placements: []'), { classes: ['ranger'] })).toBe(false);
  });

  describe('each hero wears one skin (config dual_hero.skins_per_hero)', () => {
    const S = 'source: manual, verified: true';
    const skin = (id: string, available: string) => `- { id: ${id}, name: ${id}, hero: alpha, available: ${available}, skill: { name: ${id} skill, quest: "", reward: "" }, ${S} }`;
    const d = makeData([{ path: 'skins/t.yaml', text: [skin('war_a', '{ classes: [warrior] }'), skin('war_b', '{ classes: [warrior] }'), skin('any', '{ all: true }'), skin('ran', '{ classes: [ranger] }')].join('\n') }]);
    const p = makeProfile(d, PROFILE);
    const wearers = (layout: string, ids: string[]) => [...skinWearers(lo(layout, d, p), ids)].map(([id, h]) => `${id}:${h?.id ?? '-'}`);

    it('one hero wears both skins that fit them', () => {
      expect(wearers('placements: []', ['war_a', 'war_b'])).toEqual(['war_a:alpha', 'war_b:alpha']);
    });

    it('two heroes wear one each, matched so both can be worn', () => {
      expect(wearers('partner_hero: gamma\nplacements: []', ['any', 'war_a'])).toEqual(['any:gamma', 'war_a:alpha']);
      expect(wearers('partner_hero: gamma\nplacements: []', ['ran', 'any'])).toEqual(['ran:gamma', 'any:alpha']);
    });

    it('a second skin that only fits the same hero is worn by nobody, and the checks say so', () => {
      expect(wearers('partner_hero: gamma\nplacements: []', ['war_a', 'war_b'])).toEqual(['war_a:alpha', 'war_b:-']);
      const p2 = makeProfile(d, PROFILE + 'skins: [{ id: war_a, stars: 0 }, { id: war_b, stars: 0 }]\nequipped_skins: [war_a, war_b]\nskin_quests_done: [war_a, war_b]\n');
      const issues = validateLoadout(lo('partner_hero: gamma\nplacements: []', d, p2)).filter((i) => i.code === 'skin_no_hero');
      expect(issues.map((i) => i.message)).toEqual(['war_b has no hero to wear it: in a double-up build each hero wears 1 skin that fits them, so war_b skill does nothing.']);
    });
  });
});

describe('double-up builds: hero skills and skill links', () => {
  const S = 'source: manual, verified: true';
  const effect = (n: number) => `{ trigger: passive, target: player, action: add_player_stat, player_stat: all_dmg_increase, amount: ${n} }`;
  const heroes = (id: string, cls: string, extra = '') =>
    `- { id: ${id}, name: ${id[0]!.toUpperCase()}${id.slice(1)}, class: ${cls}, rarity: rare, base_supply_ability: 5, skills: [{ id: ${id}_s, name: ${id} skill, text: "" }], skill_links: [{ stars: 4, skill: ${id}_s }], skill_effects: { ${id}_s: { status: complete, effects: [${effect(10)}] } }${extra}, ${S} }`;
  const d = combatData([{ path: 'heroes/dual.yaml', text: [heroes('war', 'warrior'), heroes('war2', 'warrior'), heroes('ran', 'ranger'), heroes('ran2', 'ranger')].join('\n') }]);
  const prof = 'heroes: [{ id: war, stars: 8 }, { id: war2, stars: 8 }, { id: ran, stars: 8, links: [ran2_s] }, { id: ran2, stars: 8 }]\nactive_hero: war\n';

  it("runs both heroes' own skills and the partner's link", () => {
    const l = combatLoadout(['blade'], '', d, prof);
    expect(heroSkillSources(l).map((s) => s.name)).toEqual(['War: war skill']);
    const dual = { ...l, ...{ partnerId: 'ran', partner: d.heroes.get('ran')! } };
    expect(heroSkillSources(dual).map((s) => s.name)).toEqual(['War: war skill', 'Ran: ran skill', 'Ran2: ran2 skill']);
  });

  it('each hero gets one link slot: the first hero at 4★, the second at 8★ (config dual_hero.link_slot_stars)', () => {
    const two = 'heroes: [{ id: war, stars: 4, links: [war2_s] }, { id: war2, stars: 8 }, { id: ran, stars: 7, links: [ran2_s] }, { id: ran2, stars: 8, links: [ran_s] }]\nactive_hero: war\n';
    const l = combatLoadout([], '', d, two);
    // One hero: every link counts.
    expect(activeLinks(l, 'war')).toEqual(['war2_s']);
    const dual = { ...l, partnerId: 'ran', partner: d.heroes.get('ran')! };
    expect(activeLinks(dual, 'war')).toEqual(['war2_s']);
    expect(activeLinks(dual, 'ran')).toEqual([]);
    expect(heroSkillSources(dual).map((s) => s.name)).toEqual(['War: war skill', 'War2: war2 skill', 'Ran: ran skill']);
    expect(validateLoadout(dual).filter((i) => i.code === 'dual_link_slot').map((i) => i.message)).toEqual([
      "In a double-up build Ran has one link slot (opens at 8★; Ran is 7★), so ran2 skill doesn't count.",
    ]);
    // Picked the other way round, Ran (7★) gets the 4★ slot.
    const swapped = { ...l, heroId: 'ran', hero: d.heroes.get('ran')!, partnerId: 'war', partner: d.heroes.get('war')! };
    expect(activeLinks(swapped, 'ran')).toEqual(['ran2_s']);
    expect(activeLinks(swapped, 'war')).toEqual([]);
  });

  it('with two links, a hero only uses their first in a double-up build', () => {
    const l = combatLoadout([], '', d, 'heroes: [{ id: war, stars: 8, links: [war2_s] }, { id: war2, stars: 8 }, { id: ran, stars: 8, links: [ran2_s] }, { id: ran2, stars: 8 }]\nactive_hero: war\n');
    const d2 = { ...l, profile: { ...l.profile, heroes: l.profile.heroes.map((h) => (h.id === 'ran' ? { ...h, links: ['ran2_s', 'x'] } : h)) }, partnerId: 'ran', partner: d.heroes.get('ran')! };
    expect(activeLinks(d2, 'ran')).toEqual(['ran2_s']);
  });

  it('a skill link still has to come from a hero of the same class', () => {
    const bad = prof.replace('links: [ran2_s]', 'links: [war2_s]');
    const l = combatLoadout([], '', d, bad);
    const issues = validateLoadout({ ...l, partnerId: 'ran', partner: d.heroes.get('ran')! });
    expect(issues.filter((i) => i.code === 'link_class').map((i) => i.message)).toEqual(['war2 skill is a warrior skill (War2); Ran is a ranger.']);
  });
});

describe('double-up builds: saves', () => {
  it('a build file keeps its second hero (version 9)', () => {
    const r = readBuild('version: 9\nhero: alpha\npartner_hero: gamma\nplacements: []\n');
    expect(r.notes).toEqual([]);
    expect(r.layout.partner_hero).toBe('gamma');
    expect(writeBuild(r.layout)).toMatch(/partner_hero: gamma/);
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(9);
  });

  it('a one-hero build writes no second hero, and older builds load as one hero', () => {
    const r = readBuild('version: 8\nhero: alpha\nplacements: []\n');
    expect(r.notes).toEqual([]);
    expect(r.layout.partner_hero).toBeUndefined();
    expect(writeBuild(r.layout)).not.toMatch(/partner_hero/);
  });

  it('a build code carries the second hero; codes made before version 9 still open', () => {
    const parts = { build: true, gear: false, pets: false, skins: false, battle: false };
    const code = encodeBuildCode({ version: 9, hero: 'alpha', partner_hero: 'gamma', placements: [] }, parts);
    expect(decodeBuildCode(code).build.partner_hero).toBe('gamma');
    const old = encodeBuildCode({ version: 8, hero: 'alpha', placements: [] }, parts);
    expect(decodeBuildCode(old).build).toEqual({ version: 8, hero: 'alpha', placements: [] });
    expect(readBuild(stringify(decodeBuildCode(old).build)).layout.partner_hero).toBeUndefined();
  });

  it('every frozen build code still opens', () => {
    const dir = join(__dirname, '..', 'fixtures', 'codes', 'A');
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.txt'))) {
      expect(() => decodeBuildCode(readFileSync(join(dir, f), 'utf8')), f).not.toThrow();
    }
  });
});
