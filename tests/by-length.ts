/**
 * The order the test files run in, and how they're split over several machines (`vitest --shard=1/8`).
 * Vitest gives each part the same number of files; here each part gets the same amount of work.
 */
import { relative } from 'node:path';
import { BaseSequencer, type TestSpecification } from 'vitest/node';

/**
 * Seconds on GitHub's machines of the files that take over 8. Rough is fine: it only decides which part a file is in.
 * A new slow file works without a line here, its part just takes longer.
 */
export const SLOW: Record<string, number> = {
  'tests/ui/arena-page-refine.test.tsx': 50,
  'tests/ui/arena-page.test.tsx': 40,
  'tests/engine/placement.test.ts': 40,
  'tests/engine/placement-optimize.test.ts': 40,
  'tests/engine/screenshot-real-1.test.ts': 40,
  'tests/engine/screenshot-real-2.test.ts': 40,
  'tests/engine/screenshot-real-3.test.ts': 40,
  'tests/engine/arena-class-coins-2.test.ts': 37,
  'tests/engine/screenshot-import.test.ts': 36,
  'tests/engine/blessing-screenshot.test.ts': 35,
  'bot/tests/puzzles.test.ts': 34,
  'tests/engine/arena-class-coins.test.ts': 28,
  'tests/ui/build-tab.test.tsx': 27,
  'tests/engine/arena-puzzles.test.ts': 20,
  'tests/engine/enhanced-slots.test.ts': 18,
  'tests/ui/feedback-oct22.test.tsx': 18,
  'tests/ui/mobile-dec12.test.tsx': 15,
  'tests/ui/feedback-oct20-late.test.tsx': 14,
  'tests/ui/puzzle-codes.test.tsx': 14,
  'tests/ui/app-saves.test.tsx': 13,
  'tests/ui/puzzle-page.test.tsx': 13,
  'tests/ui/build-ladder.test.tsx': 13,
  'tests/ui/data-and-guide.test.tsx': 13,
  'tests/ui/blessing-import.test.tsx': 12,
  'tests/ui/suggestions-dec28-second.test.tsx': 12,
  'tests/ui/feedback-nov24.test.tsx': 11,
  'bot/tests/pipeline.test.ts': 10,
  'tests/ui/workers.test.ts': 10,
  'tests/ui/feedback-nov06.test.tsx': 9,
  'tests/ui/sidebar-modes.test.tsx': 9,
  'tests/engine/screenshot-pets.test.ts': 9,
  'tests/ui/build-suggestions-dec24.test.tsx': 9,
};
/** Every other file: its tests and loading what it imports. */
const USUAL = 4;
export const secondsOf = (file: string): number => SLOW[file] ?? USUAL;

/** The files longest first; the same order on every machine. */
export const longestFirst = (files: readonly string[]): string[] =>
  [...files].sort((a, b) => secondsOf(b) - secondsOf(a) || (a < b ? -1 : 1));

/** `count` parts of about the same length: each file goes to the part with the least work so far. */
export function inParts(files: readonly string[], count: number): string[][] {
  const parts = Array.from({ length: count }, () => ({ files: [] as string[], seconds: 0 }));
  for (const file of longestFirst(files)) {
    const part = parts.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    part.files.push(file);
    part.seconds += secondsOf(file);
  }
  return parts.map((p) => p.files);
}

export class ByLength extends BaseSequencer {
  private name(spec: TestSpecification): string {
    return relative(this.ctx.config.root, spec.moduleId).replaceAll('\\', '/');
  }

  private pick(specs: TestSpecification[], names: string[]): TestSpecification[] {
    const byName = new Map(specs.map((s) => [this.name(s), s]));
    return names.map((n) => byName.get(n)!);
  }

  override async sort(specs: TestSpecification[]): Promise<TestSpecification[]> {
    return this.pick(specs, longestFirst(specs.map((s) => this.name(s))));
  }

  override async shard(specs: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!;
    return this.pick(specs, inParts(specs.map((s) => this.name(s)), count)[index - 1]!);
  }
}
