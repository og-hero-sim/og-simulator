/**
 * The storage boxes on the page, kept by each box for its own bag (scope): how many cells wide and tall it is, and
 * where in it the pointer is (in cells; null when it isn't over the box). Stored items are kept as shares of the
 * box, so turning one around its centre or the clicked tile needs this (Discord suggestion, 2027-01-02).
 */
interface StorageBox {
  w: number;
  h: number;
  pointer: { x: number; y: number } | null;
}

const boxes = new Map<string, StorageBox>();
export const setStorageBox = (scope: string, size: { w: number; h: number } | null): void => {
  if (size) boxes.set(scope, { ...size, pointer: boxes.get(scope)?.pointer ?? null });
  else boxes.delete(scope);
};
export const setStoragePointer = (scope: string, pointer: StorageBox['pointer']): void => {
  const box = boxes.get(scope);
  if (box) box.pointer = pointer;
};
export const storageBox = (scope: string): StorageBox | undefined => boxes.get(scope);
