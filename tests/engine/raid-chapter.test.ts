/** Raids (15 s, weak %-of-HP hits, defeated when time is up), typed-in attacks' on-hit statuses, and chapter rules. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chapterInfo, isBossWave } from '../../src/engine/chapters';
import { runBattle } from '../../src/engine/combat/battle';
import { resolveEnemies } from '../../src/engine/combat/montecarlo';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { EnemySchema, LayoutSchema } from '../../src/engine/model';

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const profile = loadProfile({ path: 'p.yaml', text: 'basic_stats: { hp: 5M, atk: 1.5M, initial_block: 0 }\nheroes: [{ id: erwen, stars: 3 }]\nactive_hero: erwen\n' }, data).profile!;
const lo = buildLoadout(data, profile, LayoutSchema.parse({ placements: [{ item: 'hunters_bow', x: 0, y: 0 }] }));
const battle = (b: Record<string, unknown>) => LayoutSchema.parse({ battle: b }).battle!;

describe('raids', () => {
  const b = battle({ mode: 'raid', enemy: 'raid_boss', seed: 3 });
  const r = runBattle(lo, resolveEnemies(data, b), { mode: 'raid', seed: 3, log: true });

  it('last 15 s, and when time is up I am defeated', () => {
    expect(r.duration).toBeCloseTo(15, 1);
    expect(r.winner).toBe('enemy');
    expect(r.player.hp).toBe(0);
    expect(r.log.some((e) => /Time is up: the raid boss defeats you/.test(e.detail ?? ''))).toBe(true);
  });

  it("the boss's heart takes its 10% attack and 2% hits, and the damage I deal is reported", () => {
    const heart = Object.values(r.items).find((i) => i.name === "Fiend's Heart")!;
    expect(heart.hits).toBeGreaterThan(0);
    expect([0, 1].some((big) => Math.abs(heart.damage - (big * 0.1 + (heart.hits - big) * 0.02) * r.player.maxHp) < 1)).toBe(true);
    expect(r.enemy.damageDealt).toBeGreaterThan(heart.damage);
    expect(r.player.damageDealt).toBeGreaterThan(0);
    expect(Object.values(r.items).some((i) => i.side === 'player' && i.damage > 0)).toBe(true);
  });

  it('the raid boss is Sealed Manticore, with its pictures, fought in raids only', () => {
    const boss = data.enemies.get('raid_boss')!;
    expect(boss.raid).toBe(true);
    expect(boss.name).toBe('Sealed Manticore');
    for (const pic of [boss.image, ...boss.attacks.map((a) => a.image), ...boss.tools!.map((t) => t.image)]) {
      expect(existsSync(join(__dirname, '..', '..', 'data', 'images', pic!)), pic).toBe(true);
    }
  });
});

describe("Sealed Manticore's attacks (in-game screenshots, 2026-12-20)", () => {
  const b = battle({ mode: 'raid', enemy: 'raid_boss', seed: 3 });
  const r = runBattle(lo, resolveEnemies(data, b), { mode: 'raid', seed: 3, log: true });
  const report = (name: string) => Object.values(r.items).find((i) => i.name === name)!;
  const attacksOf = (name: string) => r.log.filter((e) => e.type === 'attack' && e.detail === `${name} attacks`).map((e) => e.t);
  const tries = (name: string) => report(name).hits + report(name).misses;

  const landings = (name: string) => r.log.filter((e) => (e.type === 'hit' || e.type === 'miss') && e.source === Object.keys(r.items).find((k) => r.items[k]!.name === name)).map((e) => e.t);

  it('hits 40 times in 15 s, as in six raid recordings', () => {
    expect(tries('Rampaging Claw')).toBe(19);
    expect(tries('Chilling Claw')).toBe(13);
    expect(tries("Fiend's Heart")).toBe(1 + 7);
  });

  it("the claws hit at the recorded times, their Powerful Attacks included, and the wings don't add more", () => {
    const near = (name: string, from: number[]) => from.forEach((t, i) => expect(Math.abs(landings(name)[i]! - t)).toBeLessThan(0.021));
    near('Rampaging Claw', [1.14, 2.18, 3.2]);
    near('Chilling Claw', [0.96, 1.98, 2.98]);
    // Rampaging Claw's 4 fast hits at 3.5 s and 2 at 10.5 s; Chilling Claw's at 6.2 s and 6.9 s.
    expect(landings('Rampaging Claw').slice(3, 7).map((t) => Math.round(t * 10) / 10)).toEqual([3.5, 3.6, 3.6, 3.7]);
    expect(landings('Chilling Claw').slice(5, 8).map((t) => Math.round(t * 10) / 10)).toEqual([6.2, 6.3, 6.9]);
    const strong = (name: string) => r.log.filter((e) => e.detail === `${name} attacks (Powerful Attack)`).length;
    expect([strong('Rampaging Claw'), strong('Chilling Claw')]).toEqual([6, 3]);
  });

  it('each weapon has a cast time: it lands that long after its attack starts, and a Seal in between is too late', () => {
    expect(landings('Rampaging Claw')[0]! - attacksOf('Rampaging Claw')[0]!).toBeCloseTo(0.4, 5);
    expect(landings('Chilling Claw')[0]! - attacksOf('Chilling Claw')[0]!).toBeCloseTo(0.45, 1);
    expect(attacksOf("Fiend's Heart")[0]).toBeCloseTo(12, 5);
    expect(landings("Fiend's Heart")[0]).toBeCloseTo(12.8, 5);
    expect(landings('Rampaging Claw').at(-1)).toBeGreaterThan(12);
    expect(r.warnings.some((w) => /Assumption — cast times of Sealed Manticore.*Rampaging Claw 0.4s, Chilling Claw 0.45s, Fiend's Heart 0.8s/.test(w))).toBe(true);
  });

  it("the claws' fast bursts never miss, whatever my Evasion; their other hits do (raid recordings, 2026-12-26)", () => {
    const dodger = loadProfile({ path: 'p.yaml', text: 'basic_stats: { hp: 5M, atk: 1.5M, initial_block: 0 }\ndetailed_stats: { evasion: 85 }\nheroes: [{ id: erwen, stars: 3 }]\nactive_hero: erwen\n' }, data).profile!;
    const dlo = buildLoadout(data, dodger, LayoutSchema.parse({ placements: [] }));
    const inBurst = (t: number) => (t > 3.5 && t < 3.7) || (t > 6.19 && t < 6.3) || (t > 10.5 && t < 10.7);
    const claws = [1, 2, 3, 4, 5].flatMap((seed) => runBattle(dlo, resolveEnemies(data, b), { mode: 'raid', seed, log: true }).log.filter((e) => (e.type === 'hit' || e.type === 'miss') && /Claw/.test(e.detail ?? '')));
    const count = (type: string, burst: boolean) => claws.filter((e) => e.type === type && inBurst(e.t) === burst).length;
    expect([count('hit', true), count('miss', true)]).toEqual([50, 0]);
    expect(count('miss', false)).toBeGreaterThan(count('hit', false));
  });

  it('Freeze on the boss still slows its hit times', () => {
    const frozen = structuredClone(resolveEnemies(data, b));
    frozen[0]!.starting_statuses = [{ status: 'freeze', stacks: 100 }];
    const slow = runBattle(lo, frozen, { mode: 'raid', seed: 3, log: true });
    const first = slow.log.find((e) => e.type === 'attack' && e.detail === 'Rampaging Claw attacks')!.t;
    expect(first).toBeGreaterThan(1.3);
  });

  it("each hit takes its share of my max HP, and DMG Reduction doesn't lower it", () => {
    const armored = loadProfile({ path: 'p.yaml', text: 'basic_stats: { hp: 200M, atk: 1M, initial_block: 0 }\ndetailed_stats: { all_dmg_reduction: 40, dmg_reduction: 40 }\n' }, data).profile!;
    const alo = buildLoadout(data, armored, LayoutSchema.parse({ placements: [] }));
    const ar = runBattle(alo, resolveEnemies(data, b), { mode: 'raid', seed: 3, log: true });
    const pcts = (name: string) => {
      const id = Object.keys(ar.items).find((k) => ar.items[k]!.name === name)!;
      const hits = ar.log.filter((e) => e.type === 'damage' && e.side === 'enemy' && e.source === id);
      return [...new Set(hits.map((e) => Math.round((e.amount! / 200e6) * 1e4) / 100))].sort((x, y) => x - y);
    };
    expect(pcts('Rampaging Claw')).toEqual([1, 4]);
    expect(pcts('Chilling Claw')).toEqual([1.5, 5.5]);
    expect(pcts("Fiend's Heart")).toEqual([2, 10]);
  });

  it('after 12 s the heart attacks and both claws are Sealed for the rest of the raid', () => {
    expect(r.log.find((e) => e.detail === "Fiend's Heart: skill activates")!.t).toBeCloseTo(12.8, 5);
    expect(Math.max(...attacksOf('Rampaging Claw'), ...attacksOf('Chilling Claw'))).toBeLessThan(12);
  });

  it("Raven's Shadow Hunter attacks on every hit the boss misses", () => {
    const raven = loadProfile({ path: 'p.yaml', text: 'basic_stats: { hp: 5M, atk: 1.5M, initial_block: 0 }\nheroes: [{ id: raven, stars: 3 }]\nactive_hero: raven\n' }, data).profile!;
    const rlo = buildLoadout(data, raven, LayoutSchema.parse({ placements: [{ item: 'shadow_hunter', x: 0, y: 0 }] }));
    const rr = runBattle(rlo, resolveEnemies(data, b), { mode: 'raid', seed: 3 });
    const dodged = Object.values(rr.items).filter((i) => i.side === 'enemy').reduce((n, i) => n + i.misses, 0);
    const bow = Object.values(rr.items).find((i) => i.name === 'Shadow Hunter')!;
    // The bow alone attacks about every 2 s (at most 8 times in 15 s); everything on top comes from dodges.
    expect(dodged).toBeGreaterThan(5);
    expect(bow.attacks).toBeGreaterThanOrEqual(dodged);
    expect(bow.attacks).toBeLessThanOrEqual(dodged + 8);
  });
});

describe('enemy tools', () => {
  it('can only point at an attack the enemy has', () => {
    const enemy = { id: 'x', name: 'X', hp: 1, attacks: [{ name: 'Claw', accuracy: 85 }], tools: [{ name: 'Wing', dots: ['Clow'] }], source: 'manual', verified: false };
    expect(EnemySchema.safeParse(enemy).error?.issues[0]?.message).toBe('no attack named "Clow"');
  });
});

describe("a typed-in enemy's attacks", () => {
  it('can inflict a status on every hit', () => {
    const b = battle({
      mode: 'stage',
      seed: 1,
      enemy: { name: 'Burner', hp: '900B', attacks: [{ damage: 1, cooldown: 1, accuracy: 100, on_hit: [{ status: 'burn', stacks: 3 }] }] },
    });
    const r = runBattle(lo, resolveEnemies(data, b), { mode: 'stage', durationS: 5.05, seed: 1, log: true });
    const hits = r.log.filter((e) => e.side === 'enemy' && e.type === 'hit').length;
    expect(hits).toBeGreaterThan(0);
    expect(r.log.some((e) => e.side === 'enemy' && /burn/i.test(e.detail ?? '') && /3/.test(e.detail ?? ''))).toBe(true);
  });

  it('or have the attacker gain the status (Spike) instead of inflicting it on me', () => {
    const b = battle({
      mode: 'stage',
      seed: 1,
      enemy: { name: 'Spiky', hp: '900B', attacks: [{ damage: 1, cooldown: 1, accuracy: 100, on_hit: [{ status: 'spike', stacks: 2, self: true }] }] },
    });
    const r = runBattle(lo, resolveEnemies(data, b), { mode: 'stage', durationS: 3.05, seed: 1 });
    expect(r.enemy.statuses.spike ?? 0).toBeGreaterThan(0);
    expect(r.player.statuses.spike ?? 0).toBe(0);
  });

  it('can deal a % of my max HP', () => {
    const b = battle({ mode: 'stage', seed: 1, enemy: { name: 'Pct', hp: '900B', attacks: [{ pct_max_hp: 10, cooldown: 1, accuracy: 100 }] } });
    const r = runBattle(lo, resolveEnemies(data, b), { mode: 'stage', durationS: 1.05, seed: 1 });
    expect(r.enemy.damageDealt).toBeCloseTo(0.1 * r.player.maxHp, -3);
  });
});

describe('chapters', () => {
  it('225 chapters; 12 rounds in 3 lines of 4, 5 bosses in every 5th chapter, a short intro', () => {
    expect(chapterInfo(data, 1)).toMatchObject({ number: 1, enemies: 6, bossChapter: false, sameAs: null, known: false, lines: [[1, 2, 3], [4, 5, 6]] });
    expect(chapterInfo(data, 2).lines).toEqual([[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12]]);
    expect(chapterInfo(data, 15)).toMatchObject({ enemies: 5, bossChapter: true, sameAs: null, lines: [[1, 2, 3, 4, 5]] });
    expect(chapterInfo(data, 225).number).toBe(225);
    // Boss Rush: chapter 6 first, then every 5th from 10 (5 is a normal chapter).
    expect([5, 6, 7, 10, 25, 150, 225].map((n) => chapterInfo(data, n).bossChapter)).toEqual([false, true, false, true, true, true, true]);
    expect(chapterInfo(data, 999).number).toBe(225);
  });

  it('the boss is at the end of each line (rounds 4, 8, 12); every round of a Boss Rush', () => {
    const two = chapterInfo(data, 2);
    expect([...Array(12).keys()].map((i) => i + 1).filter((w) => isBossWave(two, w))).toEqual([4, 8, 12]);
    expect([3, 6].every((w) => isBossWave(chapterInfo(data, 1), w))).toBe(true);
    expect([1, 2, 3, 4, 5].every((w) => isBossWave(chapterInfo(data, 20), w))).toBe(true);
  });

  it('same enemies every 25 chapters inside 10-150, then a new cycle 151-225 that never matches 1-150', () => {
    expect(chapterInfo(data, 34).sameAs).toBeNull();
    expect(chapterInfo(data, 35).sameAs).toBe(10);
    expect(chapterInfo(data, 61).sameAs).toBe(11);
    expect(chapterInfo(data, 112).sameAs).toBe(12);
    expect(chapterInfo(data, 120)).toMatchObject({ sameAs: 20, enemies: 5 });
    expect(chapterInfo(data, 150).sameAs).toBe(25);
    expect(chapterInfo(data, 151).sameAs).toBeNull();
    expect(chapterInfo(data, 175).sameAs).toBeNull();
    expect(chapterInfo(data, 176).sameAs).toBe(151);
    expect(chapterInfo(data, 225).sameAs).toBe(175);
  });
});

describe('the raid boss (SPEC §7.5)', () => {
  it("ignores Execute and takes nothing from damage based on its HP", async () => {
    const { buildEnemy } = await import('../../src/engine/combat/enemy');
    const boss = data.enemies.get('raid_boss')!;
    expect(boss.immunities).toEqual(expect.arrayContaining(['execute', 'hp_based']));
    expect(boss.boss).toBe(true);
    const c = buildEnemy(boss, 100).enemy;
    expect(c.immunities.has('execute')).toBe(true);
  });
});

describe('immune to HP-based damage', () => {
  it("a value worked out from the enemy's max HP (Red Dragon's 40%) does nothing to it", () => {
    const withPet = loadProfile({ path: 'p.yaml', text: 'basic_stats: { hp: 5M, atk: 1.5M, initial_block: 0 }\nheroes: [{ id: erwen, stars: 3 }]\nactive_hero: erwen\npets: [{ id: red_dragon, stars: 0, active: true }]\n' }, data).profile!;
    const plo = buildLoadout(data, withPet, LayoutSchema.parse({ placements: [] }));
    const against = (immunities: string[]) =>
      runBattle(plo, resolveEnemies(data, battle({ mode: 'stage', seed: 1, enemy: { name: 'T', hp: '900B', attacks: [], immunities } })), { mode: 'stage', durationS: 1.05, seed: 1 });
    expect(against([]).player.damageDealt).toBeGreaterThan(100e9);
    expect(against(['hp_based']).player.damageDealt).toBeLessThan(1);
  });
});

describe('haste and "Every Ns" effects (the owner and raid recordings, 2026-12-26)', () => {
  const ticks = (haste: number, id: string, text: RegExp, extra = '', slot = `shield: { id: ${id}, rarity: mythic }`, more: { item: string; x: number; y: number }[] = []) => {
    const p = loadProfile({ path: 'p.yaml', text: `basic_stats: { hp: 5M, atk: 1.5M, initial_block: 0 }\ndetailed_stats: { item_haste: ${haste} }\nheroes: [{ id: erwen, stars: 3 }]\nactive_hero: erwen\ngear: { ${slot} }\n${extra}` }, data).profile!;
    const l = buildLoadout(data, p, LayoutSchema.parse({ placements: [{ item: id, x: 0, y: 0 }, ...more] }));
    const r = runBattle(l, resolveEnemies(data, battle({ mode: 'stage', seed: 1, enemy: { name: 'T', hp: '900B', attacks: [] } })), { mode: 'stage', durationS: 15, seed: 1, log: true, berserk: false } as Parameters<typeof runBattle>[2]);
    return r.log.filter((e) => e.type === 'effect' && e.t < 10 && text.test(e.detail ?? '')).map((e) => e.t);
  };
  const near = (at: number[], every: number) => {
    expect(at).toHaveLength(Math.floor(9.99 / every));
    at.forEach((t, i) => expect(Math.abs(t - (i + 1) * every)).toBeLessThan(0.05));
  };

  it.each([
    ['iron_shield', /additional 5%/, 4],
    ['infernal_shield', /Every 5s: Lose/, 5],
  ] as const)('%s: its interval is divided by 1 + haste', (id, text, every) => {
    near(ticks(0, id, text), every);
    near(ticks(53, id, text), every / 1.53);
  });

  it("Cleric's Gloves too", () => {
    const potion = [{ item: 'large_hp_potion', x: 1, y: 1 }];
    const slot = 'gloves: [{ id: clerics_gloves, rarity: mythic }]';
    near(ticks(0, 'clerics_gloves', /Every 5s/, '', slot, potion), 5);
    near(ticks(53, 'clerics_gloves', /Every 5s/, '', slot, potion), 5 / 1.53);
  });

  it("a pet's timer stays fixed", () => {
    const pet = 'pets: [{ id: pink_slime, stars: 0, active: true }]\n';
    const at = ticks(0, 'iron_shield', /Every 4s: Heal/, pet);
    expect(at.length).toBeGreaterThan(0);
    expect(ticks(53, 'iron_shield', /Every 4s: Heal/, pet)).toEqual(at);
  });
});
