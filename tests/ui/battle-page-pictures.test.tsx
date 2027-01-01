// @vitest-environment jsdom
/** The Battle page with pictures (user 2026-12-12): side summary chips, monster card, status chips, result banner, Monte Carlo tiles. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { loadProfile } from '../../src/engine/loader';
import { BattlePanel } from '../../src/ui/components/BattlePanel';
import { runMonteCarlo } from '../../src/engine/combat/montecarlo';
import { formatShown } from '../../src/engine/numbers';
import { MonsterSummary } from '../../src/ui/components/MonsterSummary';
import { SideSummary } from '../../src/ui/components/SideSummary';
import { StatusChip } from '../../src/ui/components/Chips';
import { combatData, combatLoadout } from '../combat-fixture';

afterEach(cleanup);

const DATA = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;

describe('status icons', () => {
  it('come from statuses.yaml for the statuses the fan kit has a picture of', () => {
    for (const id of ['burn', 'poison', 'freeze', 'stun', 'seal', 'spike', 'vamp', 'regen', 'swift', 'focus', 'dodge']) {
      expect(DATA.statuses.get(id)!.icon, id).toMatch(/T_UI_Icon_Status_\w+\.png$/);
    }
  });

  it('show in a status chip with its stacks, or a coloured dot when there is no picture', () => {
    const { container } = render(
      <>
        <StatusChip data={DATA} id="poison" stacks={279} />
        <StatusChip data={DATA} id="charge" stacks={2} />
      </>,
    );
    const [poison, charge] = container.querySelectorAll('.status-chip');
    expect(poison!.textContent).toBe('279Poison');
    expect(poison!.querySelector('img')).toBeTruthy();
    expect(charge!.querySelector('img')).toBeNull();
    expect(charge!.querySelector('.status-dot')).toBeTruthy();
  });
});

describe('side summary', () => {
  const res = loadProfile(
    {
      path: 'p.yaml',
      text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }
heroes: [{ id: raven, stars: 7 }]
active_hero: raven
gear: { rings: [{ id: natures_ring, rarity: mythic, tier: 0, level: 1 }], gloves: [] }
pets: [{ id: geezer, stars: 4, active: false }]
auras: [{ id: aura_of_vitality, stars: 1 }]
`,
    },
    DATA,
  );
  const profile = res.profile!;

  it('shows the hero card, gear with its picture and rarity edge, pets (inactive dimmed) and auras as chips', () => {
    const { container } = render(<SideSummary data={DATA} profile={profile} heroId="raven" />);
    expect(container.querySelector('.hero-mini')!.textContent).toMatch(/7★/);
    const gear = within(screen.getByText('Gear').parentElement!).getByText(DATA.gear.get('natures_ring')!.name).closest('.chip') as HTMLElement;
    expect(gear.querySelector('img')).toBeTruthy();
    expect(gear.style.borderColor).toBe('var(--r-mythic)');
    const pet = within(screen.getByText('Pets').parentElement!).getByText(DATA.pets.get('geezer')!.name).closest('.chip')!;
    expect(pet.classList.contains('dim')).toBe(true);
    expect(pet.textContent).toMatch(/4★/);
    const aura = within(screen.getByText('Auras').parentElement!).getByText(DATA.auras.get('aura_of_vitality')!.name).closest('.chip')!;
    expect(aura.querySelector('img')).toBeTruthy();
    // Empty groups share one line instead of a "none" row each.
    expect(container.querySelector('.empty-groups')!.textContent).toBe('No blessings or skins');
    expect(screen.queryByText('Skins')).toBeNull();
  });

  it('shows a monster as a card with stat tiles and its attacks, on-hit statuses as status chips', () => {
    const { container } = render(
      <MonsterSummary data={DATA} enemy={{ name: 'Slime', hp: '10M', atk: 0, block: 0, boss: true, traits: [], attacks: [{ damage: '1K', cooldown: 2, hits: 1, on_hit: [{ status: 'poison', stacks: 3 }] }] }} />,
    );
    expect(screen.getByText('boss')).toBeTruthy();
    expect([...container.querySelectorAll('.stat-tile')].map((t) => t.textContent)).toEqual(['HP10M', 'ATK0', 'Block0']);
    const attack = container.querySelector('.attack-chip')!;
    expect(attack.textContent).toMatch(/1K.*every 2s/);
    expect(attack.querySelector('.status-chip')!.textContent).toBe('3Poison');
  });
});

describe('fight results', () => {
  const data = combatData();
  const enemy = { id: 'x', name: 'Target', hp: '450K', atk: 0, block: 0, damage_reduction: 0, attacks: [], boss: false, starting_statuses: [], resistances: {}, vulnerabilities: {}, immunities: [], traits: [] };

  it('a single battle: a Win / Loss banner and each side\'s statuses at the end as chips', async () => {
    const loadout = combatLoadout(['sure', 'poisoner'], '', data);
    render(<BattlePanel loadout={loadout} battle={{ mode: 'stage', seed: 1, runs: 1, enemy }} onChange={vi.fn()} />);
    fireEvent.click(screen.getByText('Run battle'));
    const banner = (await screen.findByText(/^after /)).closest('.result-banner')!;
    expect(banner.querySelector('.badge')!.textContent).toBe('Win');
    const end = screen.getByLabelText('Buffs and debuffs');
    const cards = end.querySelectorAll('.end-card');
    expect(cards[0]!.textContent).toMatch(/Me at the end/);
    expect(within(cards[1] as HTMLElement).getByText('Poison').closest('.status-chip')!.textContent).toBe('10Poison');
  });

  it('Monte Carlo: tiles for win rate, damage, DPS, duration and HP left, then a W / L chip per battle', async () => {
    const loadout = combatLoadout(['sure'], '', data);
    render(<BattlePanel loadout={loadout} battle={{ mode: 'stage', seed: 1, runs: 4, enemy }} onChange={vi.fn()} />);
    fireEvent.click(screen.getByText('Run 4 battles'));
    const rate = (await screen.findByText('Win rate')).closest('.stat-tile')!;
    expect(rate.querySelector('.stat-tile-value')!.textContent).toBe('100.0%');
    expect(rate.textContent).toMatch(/4 of 4 won/);
    const labels = [...document.querySelectorAll('.mc .stat-tile-head')].map((h) => h.textContent);
    expect(labels).toEqual(['Win rate', 'Damage dealt', 'DPS', 'Duration', 'HP left']);
    const chips = document.querySelectorAll('.run-chip');
    expect(chips).toHaveLength(4);
    fireEvent.click(chips[2]!);
    expect(chips[2]!.classList.contains('active')).toBe(true);
  });

  it.each(['raid', 'target_dummy'])('Monte Carlo in %s: the damage tile shows the lowest and highest run beside the average (user 2026-12-24)', async (mode) => {
    const loadout = combatLoadout(['true_shot'], '', data);
    render(<BattlePanel loadout={loadout} battle={{ mode, seed: 1, runs: 20, enemy: { ...enemy, hp: '900B', starting_statuses: [{ status: 'dodge', stacks: 50 }] } }} onChange={vi.fn()} />);
    fireEvent.click(screen.getByText('Run 20 battles'));
    const tile = (await screen.findByText(/average of 20 runs/)).closest('.stat-tile')!;
    const seed = Number(document.querySelector('.run-chip')!.getAttribute('title')!.match(/Seed (\d+)/)![1]);
    const { damage } = runMonteCarlo(loadout, { ...enemy, hp: '900B', starting_statuses: [{ status: 'dodge', stacks: 50 }] } as never, 20, { mode, seed });
    expect(damage.min).toBeLessThan(damage.max);
    expect(tile.querySelector('.stat-tile-value')!.textContent).toBe(formatShown(damage.mean));
    expect(tile.querySelector('.stat-range')!.textContent).toBe(`min ${formatShown(damage.min)} – max ${formatShown(damage.max)}`);
  });
});

describe("the raid boss's weapons", () => {
  it('selecting one shows its cast time, marked as an assumption; selecting it again closes it', () => {
    const boss = DATA.enemies.get('raid_boss')!;
    const { container } = render(<MonsterSummary enemy={boss} data={DATA} />);
    for (const [name, cast] of [['Rampaging Claw', '0.4s'], ['Chilling Claw', '0.45s'], ["Fiend's Heart", '0.8s']] as const) {
      const chip = screen.getByRole('button', { name: new RegExp(name) });
      expect(container.querySelector('.attack-facts')).toBeNull();
      fireEvent.click(chip);
      expect(container.querySelector('.attack-facts')!.textContent).toContain(`Cast time${cast} assumption`);
      fireEvent.click(chip);
    }
  });
});
