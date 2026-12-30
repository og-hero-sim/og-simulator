/** The build ladder's results: the Discord bot's server fights round the clock and puts them in one file (bot/config.yaml, `ladder`). */
import { type LadderFile, readLadder } from '../../engine/arena/ladder';

export const LADDER_URL = 'https://raw.githubusercontent.com/og-hero-sim/og-simulator/ladder-data/ladder.json';
/** How often an open page looks for new results. */
export const LADDER_EVERY_MS = 60_000;

/** Null: there are no results yet (nothing was ever published). */
export async function fetchLadder(): Promise<LadderFile | null> {
  const res = await fetch(LADDER_URL, { cache: 'no-cache' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  const file = readLadder(await res.json());
  if (!file) throw new Error("the file can't be read");
  return file;
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago". */
export function ago(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  const say = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'} ago`;
  return min < 1 ? 'just now' : min < 60 ? say(min, 'minute') : min < 48 * 60 ? say(Math.floor(min / 60), 'hour') : say(Math.floor(min / 1440), 'day');
}
