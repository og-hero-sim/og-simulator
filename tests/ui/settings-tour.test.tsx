// @vitest-environment jsdom
/** The tour of the settings (Discord suggestion, 2027-01-01): every step sets what it shows, and phones skip the mouse ones. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsTour } from '../../src/ui/app/SettingsTour';
import { DEFAULT_SETTINGS, getSettings, setSettings } from '../../src/ui/settings';

function Shown({ phone = false, onClose = vi.fn() }: { phone?: boolean; onClose?: () => void }) {
  return <SettingsTour settings={getSettings()} heroes={['a.png', 'b.png']} phone={phone} onClose={onClose} />;
}
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }));

describe('tour of the settings', () => {
  beforeEach(() => setSettings({ ...DEFAULT_SETTINGS }));
  afterEach(cleanup);

  it('goes through the choices; a click sets each at once', () => {
    const onClose = vi.fn();
    render(<Shown onClose={onClose} />);
    expect(screen.getByText('1 / 11')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back' })).toHaveProperty('disabled', true);
    for (const name of ['Light', 'Large', 'On the cursor', 'Only on click', 'Ring', 'Diamond', 'Large', 'Smoothly', 'Its centre', 'Slide into place', 'Play the fight']) {
      pick(name);
      if (name !== 'Play the fight') next();
    }
    expect(getSettings()).toMatchObject({ lightTheme: true, itemClick: 'hold', itemDetails: 'click', dotShape: 'diamond', dotSize: 140, itemLook: 'ring', gearLook: 'ring', animateRotation: true, placedSquarePivot: 'center', placedOtherPivot: 'center', animatePlacing: true, battleAnimations: true });
    expect(getSettings().fontScale.app).toBe(115);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('marks what is set now, and skips the mouse choices on a phone', () => {
    render(<Shown phone />);
    expect(screen.getByText('1 / 9')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Dark' }).getAttribute('aria-checked')).toBe('true');
    next();
    next();
    expect(screen.getByRole('radiogroup', { name: 'Rarity colour' })).toBeTruthy();
  });
});
