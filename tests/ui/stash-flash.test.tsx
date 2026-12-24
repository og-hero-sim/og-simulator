// @vitest-environment jsdom
/** A pet spawn a delete moved into storage flashes a white outline there (user, 2026-12-12). */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Storage, type StoredView } from '../../src/ui/components/Storage';
import { stashedIds } from '../../src/ui/state/bagEdit';
import type { UiLayout } from '../../src/ui/state/layoutOps';

afterEach(cleanup);
const view = (id: string): StoredView => ({ id, item: 'egg', name: 'Egg', cells: [{ x: 0, y: 0 }], rotation: 0, color: '#fff', sprite: null, x: 1, y: 1 });
const box = (flash?: { ids: string[]; n: number }) =>
  render(<Storage items={[view('e'), view('r')]} width={200} height={200} selected={null} look={() => null} onSelect={() => {}} onRotate={() => {}} onDrop={() => {}} flash={flash} />);
const el = (c: HTMLElement, id: string) => c.querySelector<HTMLElement>(`[data-item="${id}"]`)!;

describe('flashing stashed pet spawns', () => {
  it('stashedIds: of the deleted items, those still in the storage box', () => {
    const after: UiLayout = { placements: [{ id: 'x', item: 'rock', x: 0, y: 0, rotation: 0, supply: false }], storage: [{ id: 'e', item: 'egg', x: 1, y: 1, rotation: 0, supply: false }] };
    expect(stashedIds(after, ['e', 'gone', null])).toEqual(['e']);
    expect(stashedIds({ placements: [] }, ['e'])).toEqual([]);
  });

  it('only the flashed items get the flash outline, and a new flash restarts it', () => {
    const { container, rerender } = box({ ids: ['e'], n: 1 });
    expect(el(container, 'e').className).toMatch(/\bflash\b/);
    expect(el(container, 'r').className).not.toMatch(/\bflash\b/);
    const first = el(container, 'e');
    rerender(<Storage items={[view('e'), view('r')]} width={200} height={200} selected={null} look={() => null} onSelect={() => {}} onRotate={() => {}} onDrop={() => {}} flash={{ ids: ['e'], n: 2 }} />);
    // A fresh element, so the CSS animation plays again.
    expect(el(container, 'e')).not.toBe(first);
    cleanup();
    expect(box().container.querySelector('.flash')).toBeNull();
  });
});
