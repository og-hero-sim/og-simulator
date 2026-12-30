/** An item, hero, skill… as three characters in a puzzle's code: its place in the build codes' table (codeTable.ts, which only ever grows). */
import { CODE_TABLE } from './codeTable';

export const ID_WIDTH = 3;
const index = new Map(CODE_TABLE.map((id, i) => [id, i]));

export function idCode(id: string): string {
  const i = index.get(id);
  if (i === undefined) throw new Error(`"${id}" isn't in the code table (npm run code-table).`);
  return i.toString(36).padStart(ID_WIDTH, '0');
}
export const idOf = (code: string): string | undefined => CODE_TABLE[parseInt(code, 36)];

/** An enhanced slot among a code's items: "zzz" where the item would be. */
export const slotCode = (c: { x: number; y: number }): string => `zzz${c.x.toString(36)}${c.y.toString(36)}0`;
export function readSlot(s: string): { x: number; y: number } | null {
  const m = /^zzz([0-9a-z])([0-9a-z])0$/.exec(s);
  return m && { x: parseInt(m[1]!, 36), y: parseInt(m[2]!, 36) };
}
