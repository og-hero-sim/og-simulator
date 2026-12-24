// @vitest-environment jsdom
/** Bags outside the Build page (Optimize's results, the Battle page) were cut off on phones (2026-12-24). */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BASE_SIZE, BagGrid, SIZE } from '../../src/ui/components/BagGrid';
import { combatLoadout } from '../combat-fixture';

const loadout = combatLoadout(['blade']);
const noop = () => {};
const Bag = ({ sized }: { sized?: boolean }) => (
  <BagGrid sized={sized} loadout={loadout} issues={[]} selected={null} hovered={null} maskEdit={false} onSelect={noop} onHover={noop} onToggleMask={noop} onDrop={noop} onKey={noop} />
);
/** A screen that is a phone or not, with `width` px for the bag. */
const screenOf = (phone: boolean, width: number) => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: phone && q.includes('max-width: 820px'), media: q, addEventListener: noop, removeEventListener: noop }));
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
};
const bagWidth = (c: HTMLElement) => parseFloat(c.querySelector<HTMLElement>('.bag')!.style.width);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a bag on a phone', () => {
  it('shrinks to the width it has, and the size goes back when it leaves', () => {
    const full = bagWidth(render(<Bag />).container);
    cleanup();
    const room = full * 0.7;
    screenOf(true, room);
    const { container, unmount } = render(<Bag />);
    expect(bagWidth(container)).toBeLessThanOrEqual(room);
    expect(bagWidth(container)).toBeGreaterThan(room * 0.9);
    unmount();
    expect(SIZE).toBe(BASE_SIZE);
  });

  it('keeps its normal size on a wide screen, and where the page sizes it', () => {
    screenOf(false, 100);
    render(<Bag />);
    expect(SIZE).toBe(BASE_SIZE);
    cleanup();
    screenOf(true, 100);
    render(<Bag sized />);
    expect(SIZE).toBe(BASE_SIZE);
  });
});
