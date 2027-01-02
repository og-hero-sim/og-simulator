// @vitest-environment jsdom
/** Meow!'s Total ATK carries over between fights (user, 2026-12-12): a small tile beside the "You" bag in the Battle tab. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { LayoutSchema } from '../../src/engine/model';
import { BattleTab } from '../../src/ui/components/BattleTab';
import { layoutToYaml } from '../../src/ui/state/layoutOps';

afterEach(cleanup);
beforeEach(() => localStorage.clear());
const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const profileOf = (yaml: string) => loadProfile({ path: 'p.yaml', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\n${yaml}` }, data).profile!;

function battleTab(heroes: string, carried?: string, onCarriedAtk = vi.fn()) {
  const layout = { ...LayoutSchema.parse({ placements: [], ...(carried ? { carried_atk: carried } : {}) }), placements: [], storage: [] };
  render(
    <BattleTab
      data={data}
      layout={layout}
      profile={profileOf(heroes)}
      layoutName=""
      builds={[]}
      battle={{ mode: 'endless_tower', seed: 1, runs: 1 }}
      onChange={vi.fn()}
      myBuild={vi.fn()}
      layoutAsBuild={vi.fn()}
      onEditEnemy={vi.fn()} onEditMine={vi.fn()}
      onOpenBuild={vi.fn()}
      onKeep={vi.fn()}
      onCarriedAtk={onCarriedAtk}
    />,
  );
  return onCarriedAtk;
}
const box = () => screen.queryByLabelText(/Meow! bonus ATK already gained/) as HTMLInputElement | null;

describe('carried ATK tile in the Battle tab', () => {
  it('shows beside the bag for Meow Mage, with the saved value, and passes edits on', () => {
    const onCarried = battleTab('heroes: [{ id: meow_mage, stars: 8 }]\nactive_hero: meow_mage\n', '850K');
    const you = screen.getByRole('region', { name: 'You' });
    expect(within(you).getByLabelText(/Meow! bonus ATK/)).toBeTruthy();
    expect(box()!.closest('.bag-with-side')).toBeTruthy();
    expect(box()!.value).toBe('850K');
    fireEvent.change(box()!, { target: { value: '1.2m' } });
    expect(onCarried).toHaveBeenLastCalledWith('1.2M');
  });

  it('shows for another hero with Meow! linked, and not without it', () => {
    battleTab('heroes: [{ id: raven, stars: 8, links: [meow] }, { id: meow_mage, stars: 8 }]\nactive_hero: raven\n');
    expect(box()).toBeTruthy();
    cleanup();
    battleTab('heroes: [{ id: raven, stars: 8 }]\nactive_hero: raven\n');
    expect(box()).toBeNull();
  });

  it('is kept in the build file (and left out at 0)', () => {
    expect(layoutToYaml({ ...LayoutSchema.parse({ placements: [], carried_atk: '1.2M' }), placements: [], storage: [] })).toMatch(/carried_atk: 1.2M/);
    expect(layoutToYaml({ ...LayoutSchema.parse({ placements: [], carried_atk_pct: 20 }), placements: [], storage: [] })).not.toMatch(/carried_atk/);
  });
});

describe("last round's Scream tile (Banshee's Hairpin)", () => {
  const tab = (artifacts: string, onCarriedCounter = vi.fn()) => {
    const layout = { ...LayoutSchema.parse({ placements: [], carried_counters: { scream: '850K' } }), placements: [{ id: 'bow', item: 'deathrattle', x: 2, y: 2, rotation: 0 as const, supply: false }], storage: [] };
    render(
      <BattleTab data={data} layout={layout} profile={profileOf(`heroes: [{ id: erwen, stars: 8 }]\nactive_hero: erwen\ngear: { weapon: { id: deathrattle, rarity: mythic, tier: 0 } }\n${artifacts}`)} layoutName="" builds={[]} battle={{ mode: 'endless_tower', seed: 1, runs: 1 }} onChange={vi.fn()} myBuild={vi.fn()} layoutAsBuild={vi.fn()} onEditEnemy={vi.fn()} onEditMine={vi.fn()} onOpenBuild={vi.fn()} onKeep={vi.fn()} onCarriedCounter={onCarriedCounter} />,
    );
    return onCarriedCounter;
  };
  const field = () => screen.queryByLabelText('Scream charged last round') as HTMLInputElement | null;
  it('shows with the artifact, keeps the value and passes edits on', () => {
    const on = tab('artifacts: [{ id: deathrattle, stars: 0 }]\n');
    expect(field()!.value).toBe('850K');
    fireEvent.change(field()!, { target: { value: '1.2m' } });
    expect(on).toHaveBeenLastCalledWith('scream', '1.2M');
  });
  it('is hidden without the artifact', () => {
    tab('');
    expect(field()).toBeNull();
  });
});
