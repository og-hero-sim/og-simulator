// @vitest-environment jsdom
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { type Profile, ProfileSchema } from '../../src/engine/model';
import { ProfileEditor, StatsEditor } from '../../src/ui/components/ProfileEditor';

afterEach(cleanup);
const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const base = ProfileSchema.parse({ basic_stats: { hp: '5M', atk: '1M', initial_block: '2M' } });

function renderWith(profile: Profile) {
  const onChange = vi.fn();
  render(<StatsEditor data={data} profile={profile} onChange={onChange} />);
  return onChange;
}

describe('Stats (Battle tab, "You" box): HP / ATK / Block tiles', () => {
  it('my Profile tab no longer has the Stats box; the enemy\'s profile and phones still do (user, 2026-12-12)', () => {
    render(<ProfileEditor data={data} profile={base} issues={[]} loadoutIssues={[]} onChange={vi.fn()} />);
    expect(screen.queryByRole('heading', { name: 'Stats' })).toBeNull();
    expect(screen.queryByLabelText('HP')).toBeNull();
    cleanup();
    render(<ProfileEditor data={data} profile={base} issues={[]} loadoutIssues={[]} showStats onChange={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Stats' })).toBeTruthy();
    expect(screen.getByLabelText('HP')).toBeTruthy();
  });

  it('HP / ATK / Block are typed in only: no Calculate mode, and an old save that used it shows its typed values (user, 2026-12-12)', () => {
    renderWith({ ...base, stat_mode: 'calculated', training: { rank: 'gmaster', number: 12, hp: 7, atk: 10, block: 3 } });
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByLabelText('Training rank')).toBeNull();
    expect(['HP', 'ATK', 'Initial Block'].map((l) => (screen.getByLabelText(l) as HTMLInputElement).value)).toEqual(['5M', '1M', '2M']);
    const tiles = [...document.querySelectorAll('.stat-tile')];
    expect(tiles.map((t) => t.querySelector('.stat-tile-head')!.textContent)).toEqual(['HP', 'ATK', 'Block']);
    expect(tiles.every((t) => t.querySelector('img'))).toBe(true);
  });

  it('an opponent can be set to my stats times a number', () => {
    const onChange = vi.fn();
    const mine = ProfileSchema.parse({ basic_stats: { hp: '50M', atk: '7.2M', initial_block: '14M' } });
    render(<StatsEditor profile={base} onChange={onChange} scaleFrom={mine} label="Opponent " />);
    expect(screen.getByLabelText('Opponent HP')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Times your stats'), { target: { value: '1.5' } });
    expect((onChange.mock.calls.at(-1)![0] as Profile).basic_stats).toEqual({ hp: '75M', atk: '10.8M', initial_block: '21M' });
  });

  it('the enemy editor keeps plain typed-in stats', () => {
    render(<ProfileEditor data={data} profile={base} issues={[]} loadoutIssues={[]} editingEnemy onChange={vi.fn()} />);
    expect(screen.queryByRole('radio', { name: /Calculate/ })).toBeNull();
  });
});
