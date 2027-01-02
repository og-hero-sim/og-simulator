// @vitest-environment jsdom
/** The Hero box header (tester + user, 2026-12-14): no class or Supply, the stars on the hero's picture. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HeroEditor, HeroInfo } from '../../src/ui/components/HeroEditor';
import { makeData, makeProfile } from '../helpers';

afterEach(cleanup);

const data = makeData();
const profile = makeProfile(data);

describe('Hero box header', () => {
  it('shows nothing for a hero I own: no class name, stars or Supply', () => {
    const { container } = render(<HeroInfo data={data} profile={profile} heroId="alpha" />);
    expect(container.textContent).toBe('');
  });

  it('still says "Not in your Profile" for a hero I don\'t own', () => {
    const { container } = render(<HeroInfo data={data} profile={{ ...profile, heroes: [] }} heroId="alpha" />);
    expect(container.textContent).toBe('Not in your Profile');
  });

  it('with no heroes saved, the open list says so and leads to the Profile page (user, 2026-12-24)', () => {
    const onProfile = vi.fn();
    const { container, rerender } = render(<HeroEditor data={data} profile={{ ...profile, heroes: [] }} heroId="alpha" onHero={vi.fn()} update={vi.fn()} onProfile={onProfile} />);
    fireEvent.click(container.querySelector('.hero-pick .slot-tile')!);
    expect(screen.getByText(/haven't saved any heroes/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Profile' }));
    expect(onProfile).toHaveBeenCalled();
    rerender(<HeroEditor data={data} profile={profile} heroId="alpha" onHero={vi.fn()} update={vi.fn()} onProfile={onProfile} />);
    expect(screen.queryByText(/haven't saved any heroes/)).toBeNull();
  });

  it('each slot shows the hero, the stars on the picture and the name beside it, with no class or Supply anywhere', () => {
    const { container } = render(<HeroEditor data={data} profile={profile} heroId="alpha" onHero={vi.fn()} update={vi.fn()} partnerId="gamma" onPartner={vi.fn()} />);
    const slots = [...container.querySelectorAll('.hero-pick')];
    expect(slots.map((s) => s.querySelector('.hero-pick-name')!.textContent)).toEqual(['alpha', 'gamma'].map((id) => data.heroes.get(id)!.name));
    for (const s of slots) expect(s.querySelector('.slot-badge')!.textContent).toMatch(/^\d+★$/);
    expect(container.textContent).not.toMatch(/Supply/);
    for (const cls of ['warrior', 'ranger', 'wizard']) expect(container.textContent).not.toMatch(new RegExp(`\\b${cls}\\b ·`));
  });
});
