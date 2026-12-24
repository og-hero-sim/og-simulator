// @vitest-environment jsdom
/** Dropdowns close once the pointer has left both the list and its bar, after a short grace delay (user, 2026-12-12). */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PicSelect } from '../../src/ui/components/PicSelect';
import { HOVER_CLOSE_MS } from '../../src/ui/hoverClose';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('dropdowns close when the pointer leaves', () => {
  it('a picture picker: leaving closes it after the grace delay; coming back in time keeps it open', () => {
    vi.useFakeTimers();
    const { container } = render(<PicSelect label="Weapon" value="a" options={[{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }]} onChange={() => {}} />);
    const root = container.querySelector('.pic-select')!;
    fireEvent.click(container.querySelector('.ps-button')!);
    expect(screen.queryByRole('listbox', { name: 'Weapon choices' })).not.toBeNull();
    // Crossing the gap between the bar and the list: back within the delay, still open.
    fireEvent.mouseLeave(root);
    act(() => void vi.advanceTimersByTime(HOVER_CLOSE_MS - 100));
    fireEvent.mouseEnter(root);
    act(() => void vi.advanceTimersByTime(HOVER_CLOSE_MS * 2));
    expect(screen.queryByRole('listbox', { name: 'Weapon choices' })).not.toBeNull();
    // Gone for good: it closes.
    fireEvent.mouseLeave(root);
    act(() => void vi.advanceTimersByTime(HOVER_CLOSE_MS + 10));
    expect(screen.queryByRole('listbox', { name: 'Weapon choices' })).toBeNull();
  });
});

describe('warnings spacing (user, 2026-12-12)', () => {
  it('a warning has room above it and from the next one', async () => {
    const css = (await import('node:fs')).readFileSync(require('node:path').join(__dirname, '..', '..', 'src/ui/styles.css'), 'utf8');
    expect(css).toMatch(/:not\(\.issue\) \+ \.issue \{ margin-top: 8px; \}/);
    expect(css).toMatch(/\.issue \+ \.issue \{ margin-top: 6px; \}/);
  });
});
