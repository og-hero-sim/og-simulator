// @vitest-environment jsdom
/** Warning colours in Settings, and colour fields with a hex code beside the swatch (user, 2026-12-12). */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readDataDir } from '../../src/engine/loader-node';

const ROOT = join(__dirname, '..', '..');
vi.mock('../../src/ui/api', () => ({
  fetchSnapshot: vi.fn(async () => ({ data: readDataDir(join(ROOT, 'data')), profile: null, layouts: [] })),
  downloadText: vi.fn(),
  saveManualEntry: vi.fn(),
  deleteManualEntry: vi.fn(),
}));
import { App } from '../../src/ui/App';
import { browserStore } from '../../src/ui/saves';
import { DEFAULT_SETTINGS, getSettings, setSettings } from '../../src/ui/settings';

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  setSettings({ ...DEFAULT_SETTINGS });
});

describe('warning colours', () => {
  it('start at the theme’s, can be typed as hex, go on the page, and Reset puts the theme’s back', async () => {
    render(<App store={browserStore(localStorage)} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }, { timeout: 10000 }));
    const look = within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('region', { name: 'Look' });
    const hex = within(look).getByLabelText('Warnings (hex)') as HTMLInputElement;
    expect(hex.value).toBe('#f2c14e');
    fireEvent.change(hex, { target: { value: '00ff88' } });
    expect(getSettings().warnColors).toEqual({ warn: '#00ff88', error: '#f37474' });
    const root = document.documentElement.style;
    expect(root.getPropertyValue('--warn')).toBe('#00ff88');
    expect(root.getPropertyValue('--warn-bg')).toBe('rgba(0, 255, 136, 0.12)');
    // Half-typed codes change nothing.
    fireEvent.change(within(look).getByLabelText('Errors (hex)'), { target: { value: '#12' } });
    expect(getSettings().warnColors!.error).toBe('#f37474');
    fireEvent.click(within(look).getByRole('button', { name: 'Reset' }));
    expect(getSettings().warnColors).toBeNull();
    expect(root.getPropertyValue('--warn')).toBe('');
  }, 30000);
});
