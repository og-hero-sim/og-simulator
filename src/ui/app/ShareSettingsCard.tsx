/** The "Share settings and layout" card of the Settings window. */
import { useState } from 'react';
import { copyText } from '../components/CodeDialogs';
import type { Settings } from '../settings';
import { applySettings, readSettingsCode, settingsCode } from '../settingsCode';

/** My settings and page layout as a code, and somebody else's in place of mine (Discord suggestion, 2026-12-29). */
export function ShareSettingsCard({ settings }: { settings: Settings }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState<{ text: string; undo?: string } | null>(null);
  const read = text.trim() ? readSettingsCode(text) : null;
  return (
    <section className="settings-card" aria-label="Share settings">
      <h3 title="Colours, text size, keybinds, where the Build page's boxes are and which are folded. No builds, nothing of your account.">Share settings and layout</h3>
      <div className="row">
        <button
          className="small"
          onClick={() => {
            const code = settingsCode(settings);
            void copyText(code).then((ok) => {
              if (!ok) setText(code);
              setNote({ text: ok ? 'Copied: send the code to anyone.' : "Copying isn't allowed here: copy the code below." });
            });
          }}
        >
          Copy mine
        </button>
        {note && (
          <span className="small muted" role="status">
            {note.text}
          </span>
        )}
        {note?.undo && (
          <button
            className="small"
            onClick={() => {
              applySettings(readSettingsCode(note.undo!)!);
              setNote({ text: 'Your own settings are back.' });
            }}
          >
            Undo
          </button>
        )}
      </div>
      <div className="row share-paste">
        <input type="text" aria-label="Settings code" placeholder="Paste a settings code" value={text} onChange={(e) => setText(e.target.value)} />
        <button
          className="small primary"
          disabled={!read}
          onClick={() => {
            const undo = settingsCode(settings);
            applySettings(read!);
            setText('');
            setNote({ text: 'Now using these settings.', undo });
          }}
        >
          Use it
        </button>
      </div>
      {text.trim() && !read && <div className="field-error small">That isn't a settings code.</div>}
    </section>
  );
}
