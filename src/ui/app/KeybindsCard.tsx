/** The Keybinds card of the Settings window. */
import { useEffect, useState } from 'react';
import { FIXED_SHORTCUTS, KEY_ACTIONS, comboOf, conflicts, keysFor, rebindKeys, showCombo } from '../keybinds';
import { type Settings, getSettings, setSettings } from '../settings';

/**
 * Settings › Keybinds (user, 2026-12-13; redone 2026-12-14 like game / VS Code keybinds): click a key to change it,
 * hover a key for its ×, the row's + adds another key, ↺ puts the default back. Escape or a click away stops
 * listening. A shortcut given to two actions is flagged.
 */
export function KeybindsCard({ settings }: { settings: Settings }) {
  const binds = settings.keybinds;
  /** What's listening for a key: an action, and the key being changed (null = adding one). */
  const [listening, setListening] = useState<{ id: string; old: string | null } | null>(null);
  const clash = conflicts(binds);
  // The number keys' own rows only while they're on (Settings › Item list).
  const actions = KEY_ACTIONS.filter((a) => settings.numberKeys || a.group !== 'Item list');
  const set = (id: string, keys: string[]) => setSettings({ keybinds: { ...getSettings().keybinds, [id]: keys } });
  const reset = (id: string) => setSettings({ keybinds: Object.fromEntries(Object.entries(getSettings().keybinds).filter(([k]) => k !== id)) });
  useEffect(() => {
    if (!listening) return;
    const onDown = (e: KeyboardEvent) => {
      const c = comboOf(e);
      if (!c) return;
      e.preventDefault();
      e.stopPropagation();
      if (c !== 'Escape') set(listening.id, rebindKeys(keysFor(listening.id, getSettings().keybinds), listening.old, c));
      setListening(null);
    };
    const onClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.('.kb-listening')) setListening(null);
    };
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('mousedown', onClick, true);
    return () => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('mousedown', onClick, true);
    };
  }, [listening]);
  const isListening = (id: string, old: string | null) => listening?.id === id && listening.old === old;
  const groups = [...new Set(actions.map((a) => a.group))];
  return (
    <section className="settings-card keybinds" aria-label="Keybinds">
      <h3 className="kb-head">
        Keybinds
        {Object.keys(binds).length > 0 && (
          <button className="small" onClick={() => setSettings({ keybinds: {} })}>
            Reset all
          </button>
        )}
      </h3>
      {groups.map((g) => (
        <div key={g} className="kb-group">
          <div className="small muted settings-sub">{g}</div>
          {actions.filter((a) => a.group === g).map((a) => {
            const keys = keysFor(a.id, binds);
            const adding = isListening(a.id, null);
            return (
              <div key={a.id} className={`kb-row small${listening?.id === a.id ? ' active' : ''}`} role="group" aria-label={a.label}>
                <span className="kb-label">{a.label}</span>
                <span className="kb-keys">
                  {keys.map((k) => {
                    const on = isListening(a.id, k);
                    const also = actions.filter((x) => x.id !== a.id && clash.get(k)?.includes(x.id)).map((x) => x.label);
                    return (
                      <span key={k} className={`kb-key${also.length ? ' clash' : ''}`}>
                        <button
                          className={`kb-chip${on ? ' kb-listening' : ''}`}
                          aria-label={`Change ${k} for ${a.label}`}
                          title={also.length ? `Also used by: ${also.join(', ')}` : 'Click to change'}
                          onClick={() => setListening(on ? null : { id: a.id, old: k })}
                        >
                          {on ? 'Press a key…' : showCombo(k)}
                        </button>
                        {!on && (
                          <button className="kb-x" aria-label={`Remove ${k} from ${a.label}`} title="Remove this key" onClick={() => set(a.id, keys.filter((x) => x !== k))}>
                            ×
                          </button>
                        )}
                      </span>
                    );
                  })}
                  {adding && <span className="kb-chip kb-listening kb-new">Press a key…</span>}
                  {keys.length === 0 && !adding && <span className="muted kb-none">none</span>}
                </span>
                <span className="kb-tools">
                  <button className={`kb-add${adding ? ' kb-listening' : ''}`} aria-label={`Add a key for ${a.label}`} title="Add another key" onClick={() => setListening(adding ? null : { id: a.id, old: null })}>
                    +
                  </button>
                  {binds[a.id] ? (
                    <button className="kb-reset" aria-label={`Reset ${a.label}`} title={`Back to the default: ${(KEY_ACTIONS.find((d) => d.id === a.id)?.keys ?? []).map(showCombo).join(', ') || 'none'}`} onClick={() => reset(a.id)}>
                      ↺
                    </button>
                  ) : (
                    <span className="kb-reset-gap" />
                  )}
                </span>
              </div>
            );
          })}
        </div>
      ))}
      <div className="kb-group">
        <div className="small muted settings-sub">Mouse and fixed keys</div>
        {FIXED_SHORTCUTS.map(([k, what]) => (
          <div key={k} className="kb-row small fixed">
            <span className="kb-label">{what}</span>
            <span className="kb-keys">
              <kbd>{k}</kbd>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
