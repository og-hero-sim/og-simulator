// @vitest-environment jsdom
/** Tester, 2026-12-25: modes from the folded sidebar, the bag growing with the window, no phone page from zooming in. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { growCellSize } from '../../src/ui/app/cellSize';
import { BASE_SIZE, BIG_SIZE, setCellSize, SIZE } from '../../src/ui/components/BagGrid';
import { MODES, SideRail, type SideTools } from '../../src/ui/components/Sidebar';
import { PHONE } from '../../src/ui/useMedia';

afterEach(cleanup);
const tools: SideTools = { onTutorial: () => {}, onExport: () => {}, exportTitle: '', onImport: () => {}, onSettings: () => {} };

describe('the folded sidebar', () => {
  const strip = (section: Parameters<typeof SideRail>[0]['section'], page: Parameters<typeof SideRail>[0]['page']) => {
    const onGo = vi.fn();
    render(<SideRail section={section} mode={section === 'profile' || section === 'puzzle' || section === 'dev' ? 'chapter' : section} page={page} onGo={onGo} tools={tools} onShow={() => {}} />);
    return { onGo, nav: within(screen.getByRole('navigation', { name: 'Sections' })) };
  };

  it('has Profile and every mode, each with a picture', () => {
    const { nav } = strip('chapter', 'bag');
    for (const name of ['Profile', ...MODES.map((m) => m.label)]) {
      expect(nav.getByRole('button', { name }).querySelector('img')!.getAttribute('src'), name).toBeTruthy();
    }
  });

  it('changes mode in one click and stays on the same page', () => {
    const { nav, onGo } = strip('chapter', 'battle');
    fireEvent.click(nav.getByRole('button', { name: 'Raid' }));
    expect(onGo).toHaveBeenCalledWith('raid', 'battle');
    fireEvent.click(nav.getByRole('button', { name: 'Optimize' }));
    expect(onGo).toHaveBeenLastCalledWith('chapter', 'optimize');
    expect(nav.getAllByRole('button', { name: 'Build' })).toHaveLength(1);
  });

  it('opens a mode on its Build page from Profile', () => {
    const { nav, onGo } = strip('profile', 'profile');
    fireEvent.click(nav.getByRole('button', { name: 'Arena' }));
    expect(onGo).toHaveBeenCalledWith('arena', 'bag');
  });
});

describe("the bag's cells on a wide window", () => {
  it('keep the normal size where there is no room, and grow with the window', () => {
    expect(growCellSize(1070, 330, 8)).toBe(BASE_SIZE);
    const wide = growCellSize(1450, 660, 8);
    const zoomedOut = growCellSize(2400, 1100, 8);
    expect(wide).toBeGreaterThan(BASE_SIZE);
    expect(zoomedOut).toBeGreaterThan(wide);
    expect(growCellSize(9000, 5000, 8)).toBe(BIG_SIZE);
  });

  it('fit the height, also with an item sticking out of the bag', () => {
    expect(growCellSize(3000, 480, 8)).toBe(60);
    expect(growCellSize(3000, 480, 10)).toBe(48);
  });

  it('fit the width too once the border beside the bag was dragged', () => {
    const free = growCellSize(2400, 1100, 8);
    expect(growCellSize(2400, 1100, 8, 700)).toBeLessThan(free);
    expect(growCellSize(2400, 1100, 8, 3000)).toBeGreaterThanOrEqual(free);
  });

  it('only grow where the page allows it, and go back', () => {
    setCellSize(70);
    expect(SIZE).toBe(BASE_SIZE);
    setCellSize(70, undefined, BIG_SIZE);
    expect(SIZE).toBe(70);
    setCellSize(null);
    expect(SIZE).toBe(BASE_SIZE);
  });
});

it('a phone is upright or used by touch, not just a narrow window', () => {
  expect(PHONE.split(', ').every((q) => q.includes('(max-width: 820px) and ('))).toBe(true);
});
