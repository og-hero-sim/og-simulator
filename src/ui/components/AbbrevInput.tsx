/** A box for a game number ("4M", "812.5K"). */
import { useEffect, useState } from 'react';
import { ABBREV_RE } from '../../engine/model';

/** Text input for K/M/B numbers that only commits valid values. */
export function AbbrevInput({ value, onCommit, label, width = 90 }: { value: string | number; onCommit: (v: string) => void; label: string; width?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const ok = ABBREV_RE.test(text.trim());
  return (
    <span>
      <input
        aria-label={label}
        value={text}
        onChange={(e) => {
          // "," is the decimal point too, and a leading "." or "," becomes "0." (user, 2026-11-24).
          const t = e.target.value.replace(/,/g, '.').replace(/^\./, '0.');
          setText(t);
          if (ABBREV_RE.test(t.trim())) onCommit(t.trim().toUpperCase());
        }}
        style={{ width, borderColor: ok ? undefined : 'var(--error)' }}
      />
      {!ok && <span className="field-error"> like 4M, 1.34M, 812.5K</span>}
    </span>
  );
}
