// @vitest-environment jsdom
/** Two heroes in the Hero box (no "Double up" box since 2026-12-14) and the item filter for two classes. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HeroEditor } from '../../src/ui/components/HeroEditor';
import { petPoints } from '../../src/ui/components/PetsEditor';
import { EMPTY_FILTER, browserEntries, filterEntries } from '../../src/ui/state/browser';
import { bagSizesFor } from '../../src/ui/state/bagSizes';
import { makeData, makeProfile } from '../helpers';

afterEach(cleanup);

const data = makeData();
const profile = makeProfile(data);

describe('Double up in the Hero box', () => {
  it('no Double up box (user, 2026-12-14): with a second hero allowed, both pickers show; without, only one', () => {
    const { rerender } = render(<HeroEditor data={data} profile={profile} heroId="alpha" onHero={vi.fn()} update={vi.fn()} />);
    expect(screen.queryByLabelText('Double up (2 heroes)')).toBeNull();
    expect(screen.queryByLabelText('Second hero')).toBeNull();
    const onPartner = vi.fn();
    rerender(<HeroEditor data={data} profile={profile} heroId="alpha" onHero={vi.fn()} update={vi.fn()} partnerId={null} onPartner={onPartner} />);
    expect(screen.queryByLabelText('Double up (2 heroes)')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    const second = screen.getByLabelText('Second hero') as HTMLSelectElement;
    expect([...second.options].map((o) => o.value)).toEqual(['', 'beta', 'gamma']);
    expect(second.options[0]!.textContent).toBe('— pick a second hero —');
    fireEvent.change(second, { target: { value: 'gamma' } });
    expect(onPartner).toHaveBeenCalledWith('gamma');
  });

  it("Testing: the second hero is optional; picking none takes them out, with their stars and blessings", () => {
    const onPartner = vi.fn();
    render(<HeroEditor data={data} profile={profile} heroId="alpha" onHero={vi.fn()} update={vi.fn()} partnerId="gamma" onPartner={onPartner} partnerOptional />);
    expect(document.body.textContent).not.toMatch(/Supply/);
    expect(screen.getAllByText('Blessings')).toHaveLength(2);
    const second = screen.getByLabelText('Second hero') as HTMLSelectElement;
    expect(second.options[0]!.textContent).toBe('— none (optional) —');
    fireEvent.change(second, { target: { value: '' } });
    expect(onPartner).toHaveBeenCalledWith(null);
  });

  it('the item filter can show two classes at once ("warrior+ranger")', () => {
    const ids = (cls: string) => filterEntries(browserEntries(data), { ...EMPTY_FILTER, cls }).map((e) => e.id);
    expect(ids('warrior')).toContain('sword');
    expect(ids('warrior')).not.toContain('bow');
    expect(ids('warrior+ranger')).toEqual(expect.arrayContaining(['sword', 'bow', 'rock']));
  });

  it("offers both classes' bag sizes, named by class, so the size is chosen as usual", () => {
    expect(bagSizesFor(data, 'warrior').map((b) => b.name)).toEqual(['Full', 'x38', 'x32', 'x26']);
    expect(bagSizesFor(data, 'warrior', 'warrior').map((b) => b.name)).toEqual(['Full', 'x38', 'x32', 'x26']);
    expect(bagSizesFor(data, 'warrior', 'ranger').map((b) => b.name)).toEqual(['Full', 'x38 warrior', 'x38 ranger', 'x32 warrior', 'x32 ranger', 'x26 warrior', 'x26 ranger']);
  });

  it('pet points use the double-up setting', () => {
    const d = makeData();
    d.config!.dual_hero.pet_activation_points = 10;
    expect(petPoints(d, profile).max).toBe(d.config!.pets.activation_points);
    expect(petPoints(d, profile, true).max).toBe(10);
  });
});
