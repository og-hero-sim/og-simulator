/** One colour setting: a swatch and a hex code. */
import { useEffect, useState } from 'react';

/**
 * A colour: the swatch opens the browser's picker, and the hex code beside it can be typed or pasted
 * (hex by default, user 2026-12-12; the browser's own picker keeps whatever mode it last used).
 */
export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <span className="theme-color small">
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
      <input
        className="hex-input"
        aria-label={`${label} (hex)`}
        value={text}
        spellCheck={false}
        maxLength={7}
        onChange={(e) => {
          const v = e.target.value.trim();
          setText(v);
          const hex = v.startsWith('#') ? v : `#${v}`;
          if (/^#[0-9a-f]{6}$/i.test(hex)) onChange(hex.toLowerCase());
        }}
        onBlur={() => setText(value)}
      />
      <span>{label}</span>
    </span>
  );
}
