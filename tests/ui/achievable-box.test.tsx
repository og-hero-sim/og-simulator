// @vitest-environment jsdom
/** The box behind "98% achievable": how a good player gets the build, in pictures instead of a notification (Discord suggestion, 2027-01-02). */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fromArenaBuild, limitsOf } from '../../src/engine/arena/league';
import { realismOf } from '../../src/engine/arena/realism';
import { RUNS } from '../../src/engine/arena/shop-run';
import { AchievableButton, stagesOf } from '../../src/ui/components/AchievableBox';
import { data } from '../class-coins';

afterEach(cleanup);
const builds = data.arena_builds.map((b) => realismOf(data, limitsOf(data, b.league)!, fromArenaBuild(b), b.start));
/** One that isn't always complete, with something merged on the way. */
const r = builds.find((x) => x.realism < 0.97 && x.route.some((s) => s.made > 0.5) && x.start.length)!;

describe('the way to a build', () => {
  it('has every item of the build once, and agrees with the score', () => {
    for (const x of builds) {
      const whole = Math.min(1, ...x.route.map((s) => s.got));
      expect(x.done).toBeLessThanOrEqual(whole + 1e-9);
      for (const s of x.route) expect(s.got && s.shop > x.rerolls * 4 + 8, s.id).toBeFalsy();
      const shown = stagesOf(x).flatMap((s) => s.steps);
      expect(shown.length).toBe(new Set(shown).size);
      const rare = x.route.filter((s) => s.got < 0.5);
      // What's left out is starting equipment that is in the build as it is: the start shows it.
      const gone = x.route.filter((s) => !shown.includes(s) && !rare.includes(s));
      for (const s of gone) expect(x.start).toContain(s.id);
    }
  });

  it('goes from early to late, each stop with its own shops', () => {
    for (const x of builds) {
      const stops = stagesOf(x);
      for (const [i, s] of stops.entries()) {
        expect(s.to).toBeGreaterThanOrEqual(s.from);
        if (i) expect(s.from).toBeGreaterThan(stops[i - 1]!.to);
      }
    }
  });
});

describe('the button', () => {
  it('opens a box with the share, the coins, the stops and one bar per run; Close shuts it', () => {
    render(<AchievableButton data={data} r={r} />);
    fireEvent.click(screen.getByRole('button'));
    const box = screen.getByRole('dialog', { name: 'How achievable this build is' });
    expect(box.querySelector('.achieve-share')!.textContent).toBe(`${Math.round(100 * r.realism)}%`);
    expect(box.querySelector('.achieve-coins')!.textContent).toMatch(new RegExp(`Average run: ${r.max} of ${r.cost}`));
    expect(box.querySelectorAll('.achieve-runs > span')).toHaveLength(RUNS);
    const stops = within(box).getAllByRole('listitem');
    expect(stops[0]!.textContent).toContain('Start');
    expect(stops[0]!.querySelectorAll('img[alt]:not([alt=coins])')).toHaveLength(r.start.length);
    expect(box.querySelectorAll('.route-merge').length).toBeGreaterThan(0);
    fireEvent.click(within(box).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it("can't be clicked while there's no score", () => {
    const { rerender } = render(<AchievableButton data={data} r={null} />);
    expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('button').textContent).toContain('…');
    rerender(<AchievableButton data={data} r={null} suggested={130} />);
    expect(screen.getByRole('button').textContent).toContain('- / ~130');
  });
});
