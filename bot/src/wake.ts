/**
 * Wakes Claude when players wrote something it should look at: the ask-claude channel (owner, 2027-01-02) and the suggestions
 * forum (owner, 2027-01-02: "I want it to work instantly when a suggestion is posted"). Each place has an open, empty pull
 * request that Claude watches: a review note there reaches the conversation that already does this work, without starting a new
 * one that notifies the owner (owner, 2027-01-02: "Yes github"). Anyone can read the note, so it only names the place, never
 * what players wrote.
 */
import type { GitHub } from './github';

export type WakePlace = 'ask-claude' | 'suggestions';

/** Leaves the note on each place's pull request (`claude_wake.pulls` in config.yaml). */
export const wakeBy = (github: Pick<GitHub, 'reviewNote'>, pulls: Record<WakePlace, number>) => async (places: WakePlace[]): Promise<void> => {
  await Promise.all(places.map((p) => github.reviewNote(pulls[p], `Something new in: ${p}. Check Discord.`)));
};

interface WakerDeps {
  wake: (places: WakePlace[]) => Promise<void>;
  /** At least this long between two wake-ups, for both places together. */
  everyS: number;
  problem: (e: unknown) => Promise<unknown>;
}

export class Waker {
  private lastWake = -Infinity;
  private timer: NodeJS.Timeout | null = null;
  private waiting = new Set<WakePlace>();

  constructor(private d: WakerDeps) {}

  /** Wakes Claude now, or as soon as it's allowed again: one visit covers everything that came in the meantime. */
  soon(place: WakePlace): void {
    this.waiting.add(place);
    if (this.timer) return;
    const wait = this.lastWake + this.d.everyS * 1000 - Date.now();
    if (wait <= 0) return void this.now();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.now();
    }, wait);
  }

  private async now(): Promise<void> {
    this.lastWake = Date.now();
    const places = [...this.waiting];
    this.waiting.clear();
    try {
      await this.d.wake(places);
    } catch (e) {
      await this.d.problem(e);
    }
  }
}
