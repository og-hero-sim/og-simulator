// @vitest-environment jsdom
/** Each tour step scrolls its own area into view, whatever the page's scroll was (user, 2026-12-12). */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { readDataDir } from '../../src/engine/loader-node';

const ROOT = join(__dirname, '..', '..');
vi.mock('../../src/ui/api', () => ({
  fetchSnapshot: vi.fn(async () => ({ data: readDataDir(join(ROOT, 'data')), profile: null, layouts: [] })),
  downloadText: vi.fn(),
  saveManualEntry: vi.fn(),
  deleteManualEntry: vi.fn(),
}));
import { App } from '../../src/ui/App';
import { APP_TOUR, inView, scrollToArea } from '../../src/ui/components/Tour';
import { browserStore } from '../../src/ui/saves';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 100, width: 100, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;

describe('tour scrolling', () => {
  it('an area is in view only if all of it is below the top bar (a taller one: its top)', () => {
    const el = document.createElement('div');
    window.innerHeight = 800;
    el.getBoundingClientRect = () => rect(300, 200);
    expect(inView(el)).toBe(true);
    el.getBoundingClientRect = () => rect(-50, 200); // scrolled above the window
    expect(inView(el)).toBe(false);
    el.getBoundingClientRect = () => rect(700, 200); // runs off the bottom
    expect(inView(el)).toBe(false);
    el.getBoundingClientRect = () => rect(20, 2000); // taller than the window: top in view
    expect(inView(el)).toBe(true);
  });

  it('centres an area that fits, and puts a taller one at the top', () => {
    const el = document.createElement('div');
    const spy = vi.fn();
    el.scrollIntoView = spy;
    window.innerHeight = 800;
    el.getBoundingClientRect = () => rect(2000, 300);
    scrollToArea(el);
    expect(spy).toHaveBeenLastCalledWith({ block: 'center' });
    el.getBoundingClientRect = () => rect(2000, 1500);
    scrollToArea(el);
    expect(spy).toHaveBeenLastCalledWith({ block: 'start' });
    expect(el.style.scrollMarginTop).toMatch(/px$/);
  });

  it('every step with an area scrolls to it', async () => {
    const scrolled = new Set<string>();
    const had = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      const t = this.getAttribute('data-tour');
      if (t) scrolled.add(t);
    };
    onTestFinished(() => {
      Element.prototype.scrollIntoView = had;
    });
    render(<App store={browserStore(localStorage)} />);
    await screen.findByRole('region', { name: 'How to use the simulator' }, { timeout: 10000 });
    fireEvent.click(screen.getByRole('button', { name: 'Take the tour' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Take the tour?' })).getByRole('button', { name: 'Start the tour' }));
    const tour = () => within(screen.getByRole('dialog', { name: 'Tutorial' }));
    for (let i = 0; i < APP_TOUR.length; i++) {
      const step = APP_TOUR[i]!;
      if (step.target) await waitFor(() => expect(scrolled.has(step.target!), step.target).toBe(true));
      if (i < APP_TOUR.length - 1) fireEvent.click(tour().getByRole('button', { name: 'Next' }));
    }
  }, 30000);
});
