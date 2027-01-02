/**
 * Wakes Claude when players wrote something it should look at: the ask-claude channel (owner, 2027-01-02) and the suggestions
 * forum (owner, 2027-01-02: "I want it to work instantly when a suggestion is posted"). Both share one address and token
 * (deploy/set-claude-wake.sh) and one limit. Only the place's name is sent, never what players wrote: Claude reads that in
 * Discord, marked as theirs.
 */
export type WakePlace = 'ask-claude' | 'suggestions';

/** Starts the scheduled task that passes the word on. */
export const wakeBy = (url: string, token: string, fetchFn: typeof fetch = fetch) => async (places: WakePlace[]): Promise<void> => {
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'anthropic-version': '2026-10-21', 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: `There is something new in: ${places.join(', ')}.` }),
  });
  if (!res.ok) throw new Error(`Waking Claude failed (${res.status}).`);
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
