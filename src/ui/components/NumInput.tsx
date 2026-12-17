/**
 * A number box that never fights the keyboard (user, 2026-11-24): the text can be erased completely (the box then
 * shows a small warning and keeps the last number until something is typed), "." or "," is the decimal point, and
 * typing "." or "," first gives "0.". Only whole numbers are passed on, as the same change event a native
 * <input type="number"> sends, so existing handlers (Number(e.target.value) …) work unchanged.
 * Arrow up / down step by `step` (default 1).
 */
import { type ChangeEvent, type InputHTMLAttributes, type KeyboardEvent, useEffect, useRef, useState } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  value: number | string | undefined | null;
  onChange?: (e: { target: { value: string } }) => void;
  /** An empty box is a valid value (optional fields): it's passed on as "" with no warning. */
  allowEmpty?: boolean;
};

/** What was typed, tidied: "," → ".", a leading "." → "0.", anything but digits, one ".", a leading "-" dropped. */
export function tidyNumber(raw: string): string {
  let s = raw.replace(/,/g, '.').replace(/[^0-9.\-eE+]/g, '');
  const neg = s.startsWith('-');
  s = s.replace(/-/g, '');
  const dot = s.indexOf('.');
  if (dot >= 0) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '');
  if (s.startsWith('.')) s = `0${s}`;
  return (neg ? '-' : '') + s;
}

/** The number a box's text means, or null while it's empty or unfinished ("", "-", "0.", "1e"). */
export function parseNumber(text: string): number | null {
  if (!/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(text) && !/^-?\d+\.$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

const asText = (v: Props['value']) => (v === undefined || v === null || (typeof v === 'number' && !Number.isFinite(v)) ? '' : String(v));

export function NumInput({ value, onChange, allowEmpty = false, step, onBlur, onKeyDown, className, title, style, ...rest }: Props) {
  const [text, setText] = useState(asText(value));
  const typing = useRef(false);
  // A new value from outside (another control, a clamp) replaces the text unless the text already means it.
  useEffect(() => {
    const now = asText(value);
    setText((t) => {
      if (t === now) return t;
      const n = parseNumber(t);
      if (n !== null && typeof value === 'number' && Math.abs(n - value) < 1e-12) return t;
      if (t === '' && typing.current) return t;
      return now;
    });
  }, [value]);
  const send = (t: string) => onChange?.({ target: { value: t } });
  const change = (e: ChangeEvent<HTMLInputElement>) => {
    typing.current = true;
    const t = tidyNumber(e.target.value);
    setText(t);
    if (t === '') {
      if (allowEmpty) send('');
      return;
    }
    const n = parseNumber(t);
    if (n !== null) send(String(n));
  };
  const empty = !allowEmpty && text === '';
  const unfinished = text !== '' && parseNumber(text) === null;
  const stepBy = (dir: 1 | -1) => {
    const size = typeof step === 'number' ? step : step && step !== 'any' ? Number(step) || 1 : 1;
    const base = parseNumber(text) ?? (typeof value === 'number' ? value : 0);
    const next = Math.round((base + dir * size) * 1e6) / 1e6;
    setText(String(next));
    send(String(next));
  };
  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={text}
      className={`${className ?? ''}${empty || unfinished ? ' num-warn' : ''}`.trim() || undefined}
      style={style}
      title={empty ? `Empty: type a number${asText(value) ? ` (${asText(value)} is kept until you do)` : ''}` : unfinished ? 'Not a number yet' : title}
      onChange={change}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        onKeyDown?.(e);
        if (e.defaultPrevented || rest.readOnly || rest.disabled) return;
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          stepBy(e.key === 'ArrowUp' ? 1 : -1);
        }
      }}
      onBlur={(e) => {
        typing.current = false;
        // Left empty or unfinished: back to the number that's kept.
        if ((empty || unfinished) && !allowEmpty) setText(asText(value));
        onBlur?.(e);
      }}
    />
  );
}
