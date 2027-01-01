// @vitest-environment jsdom
import { join } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { battleFlags, statApplies } from '../../src/engine/combat/relevance';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { loadProfile } from '../../src/engine/loader';
import { SideSummary } from '../../src/ui/components/SideSummary';

afterEach(cleanup);

const DATA = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const name = (id: string) => DATA.auras.get(id)!.name;

// User, 2026-12-12: boss DMG auras don't matter in PvP, PvP DMG auras don't matter against monsters,
// and against a normal chapter enemy neither does.
describe('which fights a battle holds', () => {
  const normal = [...DATA.enemies.values()].find((e) => !e.boss && !e.build && !e.raid)!.id;
  const boss = [...DATA.enemies.values()].find((e) => e.boss && !e.raid)?.id ?? 'raid_boss';

  it('Arena is PvP and never a boss', () => {
    expect(battleFlags(DATA, { mode: 'arena', enemy: normal })).toEqual({ pvp: true, boss: false });
  });
  it('a normal chapter enemy is neither; a boss enemy or a Boss Rush fight is a boss', () => {
    expect(battleFlags(DATA, { mode: 'stage', enemy: normal })).toEqual({ pvp: false, boss: false });
    expect(battleFlags(DATA, { mode: 'stage', enemy: boss })).toEqual({ pvp: false, boss: true });
    expect(battleFlags(DATA, { mode: 'boss_rush', enemy: normal })).toEqual({ pvp: false, boss: true });
    expect(battleFlags(DATA, { mode: 'raid', enemy: 'raid_boss' })).toEqual({ pvp: false, boss: true });
  });
  it('with no enemy picked yet it goes by the mode', () => {
    expect(battleFlags(DATA, { mode: 'stage' })).toEqual({ pvp: false, boss: false });
    expect(battleFlags(DATA, { mode: 'gauntlet' })).toEqual({ pvp: false, boss: true });
  });
  it('boss and PvP DMG only count in their fights; other stats always', () => {
    const none = { pvp: false, boss: false };
    expect(statApplies('final_dmg_boss_increase', none)).toBe(false);
    expect(statApplies('final_dmg_pvp_increase', { pvp: true, boss: false })).toBe(true);
    expect(statApplies('hp_pct', none)).toBe(true);
    expect(statApplies(undefined, none)).toBe(true);
  });
});

describe('auras in the side summary', () => {
  const profile = loadProfile(
    {
      path: 'p.yaml',
      text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }
heroes: [{ id: raven, stars: 7 }]
active_hero: raven
gear: { rings: [], gloves: [] }
pets: []
auras: [{ id: aura_of_vitality, stars: 0 }, { id: stars_blessing, stars: 0 }, { id: blessing_of_order, stars: 1 }]
`,
    },
    DATA,
  ).profile!;
  const shown = (flags: { pvp: boolean; boss: boolean }) => {
    const { container } = render(<SideSummary data={DATA} profile={profile} heroId="raven" flags={flags} />);
    const names = [...container.querySelectorAll('.chip-name')].map((e) => e.textContent);
    cleanup();
    return names;
  };

  it('PvP hides boss DMG auras', () => {
    expect(shown({ pvp: true, boss: false })).toEqual([name('aura_of_vitality'), name('blessing_of_order')]);
  });
  it('a boss hides PvP DMG auras', () => {
    expect(shown({ pvp: false, boss: true })).toEqual([name('aura_of_vitality'), name('stars_blessing')]);
  });
  it('a normal enemy hides both', () => {
    expect(shown({ pvp: false, boss: false })).toEqual([name('aura_of_vitality')]);
  });
});
