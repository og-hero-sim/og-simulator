// @vitest-environment jsdom
/** The Hero box header (tester + user, 2026-12-14): no class or Supply, the stars beside the hero's name in the picker. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { HeroEditor, HeroInfo } from '../../src/ui/components/SetupEditors';
import { makeData, makeProfile } from '../helpers';

afterEach(cleanup);

const data = makeData();
const profile = makeProfile(data);
const css = readFileSync('src/ui/styles.css', 'utf8');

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
    fireEvent.click(container.querySelector('.hero-select .ps-button')!);
    expect(screen.getByText(/haven't saved any heroes/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Profile' }));
    expect(onProfile).toHaveBeenCalled();
    rerender(<HeroEditor data={data} profile={profile} heroId="alpha" onHero={vi.fn()} update={vi.fn()} onProfile={onProfile} />);
    expect(screen.queryByText(/haven't saved any heroes/)).toBeNull();
  });

  it('the closed hero picker shows the stars right after the name, with no class or Supply anywhere', () => {
    const { container } = render(<HeroEditor data={data} profile={profile} heroId="alpha" onHero={vi.fn()} update={vi.fn()} partnerId="gamma" onPartner={vi.fn()} />);
    const buttons = [...container.querySelectorAll('.hero-select .ps-button')];
    expect(buttons).toHaveLength(2);
    for (const b of buttons) {
      const name = b.querySelector('.ps-name')!;
      expect(name.nextElementSibling?.className).toBe('ps-tag');
      expect(name.nextElementSibling?.textContent).toMatch(/^\d+★$/);
    }
    expect(container.textContent).not.toMatch(/Supply/);
    for (const cls of ['warrior', 'ranger', 'wizard']) expect(container.textContent).not.toMatch(new RegExp(`\\b${cls}\\b ·`));
  });

  it('the stylesheet shows the tag in the hero picker button only (other pickers keep it hidden)', () => {
    expect(css).toMatch(/\.ps-button \.ps-tag \{ display: none; \}/);
    expect(css).toMatch(/\.hero-select \.ps-button \.ps-tag \{ display: inline;/);
  });
});
