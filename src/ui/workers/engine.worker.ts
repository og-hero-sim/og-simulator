/// <reference lib="webworker" />
/** One engine worker of the pool (pool.ts): runs the jobs it's sent, see src/engine/workers/handler.ts. */
import { loadScreenshotWasm } from '../../engine/screenshot/wasm';
import { type EngineJob, EngineWorkerState } from '../../engine/workers/handler';
import wasmUrl from '../../engine/screenshot/og_screenshot.wasm?url';

// The Rust screenshot reader: reading works without it too (same results, a little slower), so a failure is fine.
void fetch(wasmUrl)
  .then((r) => r.arrayBuffer())
  .then((bytes) => loadScreenshotWasm(bytes))
  .catch(() => false);

const state = new EngineWorkerState();
self.onmessage = (e: MessageEvent<{ id: number; job: EngineJob }>) => {
  state.handle(e.data.id, e.data.job, (m) => self.postMessage(m));
  if (e.data.job.type === 'data') setTimeout(() => state.warm(), 0);
};
