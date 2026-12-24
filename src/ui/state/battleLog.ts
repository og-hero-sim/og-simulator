/** The battle event log as plain text, for the log's Copy and Save .txt buttons (user, 2026-12-14). */
import type { BattleEvent } from '../../engine/combat/types';

/** One line per event, as the log shows it: time, then what happened (on screen, `pad` is a no-break space). */
export const logLine = (e: Pick<BattleEvent, 't' | 'type' | 'detail'>, pad = ' ') => `${e.t.toFixed(1).padStart(5, pad)}s ${e.detail ?? e.type}`;

export function logText(events: readonly Pick<BattleEvent, 't' | 'type' | 'detail'>[], title?: string): string {
  return [...(title ? [title, ''] : []), ...events.map((e) => logLine(e))].join('\n') + '\n';
}

/** A file name with nothing a file system refuses: battle-log-<who>-seed-<seed>.txt */
export function logFileName(seed: number | string, who?: string): string {
  const clean = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').toLowerCase();
  return ['battle-log', who ? clean(who) : '', `seed-${clean(String(seed))}`].filter(Boolean).join('-') + '.txt';
}
