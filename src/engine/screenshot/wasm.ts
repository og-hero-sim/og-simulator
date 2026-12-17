/**
 * The Rust/WebAssembly pixel comparison (rust/screenshot, speed-up plan part B). `compare` in match.ts uses it
 * once loaded and otherwise runs its own TypeScript loop: both give exactly the same numbers.
 *
 * Buffers live in the module's memory: each board and template is copied in once per reading and freed when the
 * reading ends (beginReading / endReading).
 */

interface Exports {
  memory: WebAssembly.Memory;
  alloc(len: number): number;
  dealloc(ptr: number, len: number): void;
  compare(
    data: number,
    bg: number,
    loose: number,
    width: number,
    height: number,
    r: number,
    g: number,
    b: number,
    px: number,
    pxLen: number,
    n: number,
    rim: number,
    rimLen: number,
    ox: number,
    oy: number,
    fade: number,
    need: number,
    out: number,
  ): void;
}

interface BoardBuf {
  data: number;
  bg: number;
  loose: number;
  width: number;
  height: number;
}
interface TemplateBuf {
  px: number;
  pxLen: number;
  rim: number;
  rimLen: number;
}

let wasm: Exports | null = null;
let out = 0;
let allocated: [number, number][] = [];
let depth = 0;
let boards = new WeakMap<object, BoardBuf>();
let templates = new WeakMap<object, TemplateBuf>();

/** Loads the module (its .wasm bytes). Returns false (and keeps the TypeScript loop) if it can't. */
export async function loadScreenshotWasm(bytes: BufferSource): Promise<boolean> {
  try {
    const { instance } = await WebAssembly.instantiate(bytes, {});
    wasm = instance.exports as unknown as Exports;
    out = wasm.alloc(16);
    return true;
  } catch {
    wasm = null;
    return false;
  }
}

export const screenshotWasmLoaded = () => wasm !== null;

/** Stop using the module (tests compare both). */
export function unloadScreenshotWasm(): void {
  wasm = null;
}

function copyIn(bytes: Uint8Array | Uint8ClampedArray | Float32Array | Int16Array): number {
  const w = wasm!;
  const view = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ptr = w.alloc(view.length);
  allocated.push([ptr, view.length]);
  new Uint8Array(w.memory.buffer, ptr, view.length).set(view);
  return ptr;
}

/** Start of a reading: buffers made until endReading are freed then. */
export function beginReading(): void {
  depth++;
}

export function endReading(): void {
  if (--depth > 0) return;
  depth = 0;
  if (wasm) for (const [p, n] of allocated) wasm.dealloc(p, n);
  allocated = [];
  boards = new WeakMap();
  templates = new WeakMap();
}

/** `compare` in the module, or null when it isn't loaded. */
export function wasmCompare(
  board: { width: number; height: number; data: Uint8ClampedArray },
  bgMask: Uint8Array,
  looseMask: Uint8Array,
  cellBg: readonly [number, number, number],
  t: { px: Float32Array; n: number; rim: Int16Array },
  ox: number,
  oy: number,
  fade: boolean,
  need = -Infinity,
): { score: number; evidence: number } | null {
  const w = wasm;
  if (!w || depth === 0) return null;
  let b = boards.get(board);
  if (!b || (looseMask !== bgMask && b.loose === b.bg)) {
    b = { data: copyIn(board.data), bg: copyIn(bgMask), loose: 0, width: board.width, height: board.height };
    b.loose = looseMask === bgMask ? b.bg : copyIn(looseMask);
    boards.set(board, b);
  }
  let tb = templates.get(t);
  if (!tb) {
    tb = { px: copyIn(t.px), pxLen: t.px.length, rim: t.rim.length ? copyIn(t.rim) : 0, rimLen: t.rim.length };
    templates.set(t, tb);
  }
  w.compare(b.data, b.bg, b.loose, b.width, b.height, cellBg[0], cellBg[1], cellBg[2], tb.px, tb.pxLen, t.n, tb.rim, tb.rimLen, ox, oy, fade ? 1 : 0, need, out);
  const res = new Float64Array(w.memory.buffer, out, 2);
  return { score: res[0]!, evidence: res[1]! };
}
