/** What the app says: the short message in a corner, and the notes about what loading a file changed. */
import { useEffect, useState } from 'react';
import type { SaveNote } from '../../engine/saves';
import { useLeaving } from '../leaving';

/** How long a plain message stays. */
const MESSAGE_MS = 7000;
/** How long "No room" stays (owner, 2026-12-30: "dismiss the no room warning after like 5s"). */
const BRIEF_MS = 5000;

export function useMessages() {
  const [message, setMessage] = useState<{ text: string; detail?: string; error?: boolean; brief?: boolean; action?: { label: string; run: () => void } } | null>(null);
  // A plain message and a brief warning go away by themselves; an error or one with a button stays until it's closed.
  const [shownMessage, messageLeaving] = useLeaving(message);
  useEffect(() => {
    if (!message || (message.error && !message.brief) || message.action) return;
    const t = setTimeout(() => setMessage(null), message.brief ? BRIEF_MS : MESSAGE_MS);
    return () => clearTimeout(t);
  }, [message]);
  /** What loading or importing a file had to change or drop. */
  const [notice, setNotice] = useState<{ title: string; notes: SaveNote[] } | null>(null);
  const say = (text: string, error: boolean | 'brief' = false, action?: { label: string; run: () => void }, detail?: string) => setMessage({ text, ...(detail ? { detail } : {}), error: !!error, brief: error === 'brief', ...(action ? { action } : {}) });
  /** Show what loading a file had to change; info-only notes are shown too (they explain an upgrade). */
  const showNotes = (title: string, notes: SaveNote[]) => setNotice(notes.length ? { title, notes } : null);
  return { message: shownMessage, messageLeaving, setMessage, say, notice, setNotice, showNotes };
}
export type Messages = ReturnType<typeof useMessages>;
