/**
 * The bag cell under the pointer (bag coordinates), kept by the bag as the pointer moves: a placed item can turn
 * around it (Settings "around the cursor", tester's Discord suggestion 2026-12-12). null when the pointer isn't
 * over a bag.
 */
import type { Cell } from '../../engine/bag';

let cell: Cell | null = null;
export const setPointerCell = (c: Cell | null) => {
  cell = c;
};
export const pointerCell = (): Cell | null => cell;
