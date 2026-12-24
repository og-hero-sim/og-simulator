// @vitest-environment jsdom
/** The Optimize page of each mode (user, 2026-12-24): only what that mode needs, and results that stay with their mode. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { loadProfile } from '../../src/engine/loader';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema } from '../../src/engine/model';
import type { Section } from '../../src/ui/components/BattleTab';
import { OptimizePanel } from '../../src/ui/components/OptimizePanel';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
const profile = loadProfile({ path: 'p.yaml', text: 'basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: fighter, stars: 9 }]\nactive_hero: fighter\n' }, data).profile!;
const bow = { id: 'b1', item: 'hunters_bow', x: 0, y: 0 };
const page = (section: Section, battle: object | undefined, props: object = {}) => {
  const layout = LayoutSchema.parse({ placements: [bow, { ...bow, id: 's1', x: 4, supply: true }], battle });
  return <OptimizePanel data={data} profile={profile} layout={layout} layoutName="mine" loadout={buildLoadout(data, profile, layout)} layouts={['foe one']} layoutAsBuild={vi.fn(async () => ({ profile, placements: [] }))} onApply={vi.fn()} section={section} {...props} />;
};
const runButton = () => screen.queryByRole('button', { name: /Run optimization|Test my build/ }) as HTMLButtonElement | null;
afterEach(cleanup);

describe('the Optimize page of each mode', () => {
  it('Arena: builds to tick, matchup settings', () => {
    render(page('arena', undefined));
    expect(screen.getByRole('checkbox', { name: /foe one/ })).toBeTruthy();
    expect(screen.getByText(/Balance matchups/)).toBeTruthy();
    expect(runButton()!.disabled).toBe(true);
  });

  it('Raid: the boss, no builds to tick, no coin budget; the result is damage, without the shop items', async () => {
    const { container, rerender } = render(page('raid', { mode: 'raid', enemy: 'raid_boss' }));
    expect(container.textContent).toContain(data.enemies.get('raid_boss')!.name);
    expect(screen.queryByRole('checkbox', { name: /foe one/ })).toBeNull();
    expect(screen.queryByText('Value up to')).toBeNull();
    expect(screen.queryByText(/Balance matchups/)).toBeNull();
    expect(screen.getByText(/the 1 in this build is left out/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Builds to try'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Battles per build'), { target: { value: '2' } });
    fireEvent.click(runButton()!);
    expect(await screen.findByText('Builds tried (1)', {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Damage' })).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Wins' })).toBeNull();
    // Its results stay with the raid.
    rerender(page('arena', undefined));
    expect(screen.queryByText('Builds tried (1)')).toBeNull();
    rerender(page('raid', undefined));
    expect(screen.getByText('Builds tried (1)')).toBeTruthy();
  }, 20000);

  it('Chapters: the enemy of the Battle page, or a button to go and pick one', () => {
    const onBattlePage = vi.fn();
    const { container, rerender } = render(page('chapter', undefined, { onBattlePage }));
    expect(runButton()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open the Battle page' }));
    expect(onBattlePage).toHaveBeenCalled();
    rerender(page('chapter', { mode: 'stage', enemy: { id: 'custom_enemy', name: 'Slime', hp: '1M', atk: 1 } }, { onBattlePage }));
    expect(container.textContent).toContain('Slime');
    expect(runButton()!.disabled).toBe(false);
  });

  it("Endless Tower and Double Up say their monsters aren't entered, with nothing to run", () => {
    for (const s of ['endless', 'double_up'] as const) {
      render(page(s, undefined));
      expect(screen.getByText(/can't be optimized yet: its monsters aren't entered/)).toBeTruthy();
      expect(runButton()).toBeNull();
      cleanup();
    }
  });
});

it('phones show the results under the settings, in one column', () => {
  const css = readFileSync(join(__dirname, '../../src/ui/styles.css'), 'utf8');
  const wide = css.indexOf('@media (max-width: 1480px) { .main.optimize');
  const phone = css.indexOf('@media (max-width: 820px) { .main.optimize { grid-template-columns: minmax(0, 1fr); } }');
  expect(phone).toBeGreaterThan(wide); // the later rule wins
});
