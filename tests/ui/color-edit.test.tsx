// @vitest-environment jsdom
/** Advanced colours (user, 2026-12-13): Ctrl+click picks a part; recolour it or every part like it; undo / reset. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ColorEditor, colorCss, exactSelector, similarSelector } from '../../src/ui/colorEdit';
import { DEFAULT_SETTINGS, getSettings, setSettings } from '../../src/ui/settings';

afterEach(() => {
  cleanup();
  setSettings({ ...DEFAULT_SETTINGS });
});
beforeEach(() => localStorage.clear());

function Page() {
  return (
    <div data-tour="box">
      <button className="primary active">Save</button>
      <button className="primary">Load</button>
      <button>Other</button>
    </div>
  );
}

describe('selectors', () => {
  it('"all like it" ignores state classes; "just this one" is a path from a named part', () => {
    render(<Page />);
    const [save, load] = screen.getAllByRole('button');
    expect(similarSelector(save!)).toBe('button.primary');
    expect(document.querySelectorAll(similarSelector(save!)).length).toBe(2);
    const one = exactSelector(load!);
    expect(document.querySelectorAll(one)).toHaveLength(1);
    expect(document.querySelector(one)).toBe(load);
    expect(colorCss([{ sel: 'button.primary', prop: 'color', value: '#ff0000' }])).toBe('button.primary { color: #ff0000 !important; }');
  });
});

describe('colour mode', () => {
  it('Ctrl+click picks a part (the click does nothing else), Apply adds a rule, Undo and Reset take them off', () => {
    const clicked = vi.fn();
    render(
      <>
        <div data-tour="box">
          <button className="primary" onClick={clicked}>
            Save
          </button>
        </div>
        <ColorEditor />
      </>,
    );
    expect(screen.queryByRole('toolbar', { name: 'Colour mode' })).toBeNull();
    act(() => setSettings({ colorEdit: true }));
    const save = screen.getByRole('button', { name: 'Save' });
    fireEvent.click(save, { ctrlKey: true });
    expect(clicked).not.toHaveBeenCalled();
    const pop = screen.getByRole('dialog', { name: 'Recolour' });
    fireEvent.click(within(pop).getByRole('radio', { name: 'Text' }));
    fireEvent.change(within(pop).getByLabelText('New colour'), { target: { value: '#123456' } });
    fireEvent.click(within(pop).getByRole('button', { name: 'Apply' }));
    expect(getSettings().colorRules).toEqual([{ sel: 'button.primary', prop: 'color', value: '#123456' }]);
    expect(document.getElementById('og-custom-colors')!.textContent).toContain('button.primary { color: #123456 !important; }');
    fireEvent.click(within(pop).getByRole('radio', { name: 'Just this one' }));
    fireEvent.click(within(pop).getByRole('button', { name: 'Apply' }));
    expect(getSettings().colorRules).toHaveLength(2);
    const bar = screen.getByRole('toolbar', { name: 'Colour mode' });
    fireEvent.click(within(bar).getByRole('button', { name: 'Undo' }));
    expect(getSettings().colorRules).toHaveLength(1);
    fireEvent.click(within(bar).getByRole('button', { name: 'Reset all' }));
    expect(getSettings().colorRules).toEqual([]);
    expect(document.getElementById('og-custom-colors')).toBeNull();
    // A plain click still works.
    fireEvent.click(save);
    expect(clicked).toHaveBeenCalledTimes(1);
    fireEvent.click(within(bar).getByRole('button', { name: 'Done' }));
    expect(getSettings().colorEdit).toBe(false);
  });

  it('Ctrl+click on another part loads the colour of the kind chosen (Text, not Background); choosing one keeps the pick open', () => {
    render(
      <>
        <button style={{ color: 'rgb(1, 2, 3)', backgroundColor: 'rgb(200, 0, 0)' }}>Save</button>
        <button style={{ color: 'rgb(4, 5, 6)', backgroundColor: 'rgb(0, 200, 0)' }}>Load</button>
        <ColorEditor />
      </>,
    );
    act(() => setSettings({ colorEdit: true }));
    const shown = () => (screen.getByLabelText('New colour') as HTMLInputElement).value;
    fireEvent.click(screen.getByRole('button', { name: 'Save' }), { ctrlKey: true });
    expect(shown()).toBe('#c80000');
    fireEvent.click(screen.getByRole('radio', { name: 'Text' }));
    expect(screen.getByRole('dialog', { name: 'Recolour' })).toBeTruthy();
    expect(shown()).toBe('#010203');
    fireEvent.click(screen.getByRole('button', { name: 'Load' }), { ctrlKey: true });
    expect(shown()).toBe('#040506');
  });

  it('kept across reloads; broken rules are dropped', async () => {
    localStorage.setItem('og-sim/settings', JSON.stringify({ colorRules: [{ sel: 'button.primary', prop: 'color', value: '#123456' }, { sel: 'x } body {', prop: 'color', value: '#000000' }, { sel: 'a', prop: 'width', value: '#000000' }] }));
    vi.resetModules();
    const fresh = await import('../../src/ui/settings');
    expect(fresh.getSettings().colorRules).toEqual([{ sel: 'button.primary', prop: 'color', value: '#123456' }]);
  });
});
