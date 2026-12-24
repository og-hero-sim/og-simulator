/**
 * A search box with a ✕ that clears it (user, 2026-11-24). Takes the props of an <input>; clearing sends the same
 * change event typing "" would, and puts the cursor back in the box.
 */
import { type ChangeEvent, type InputHTMLAttributes, useRef } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string;
  onChange: (e: ChangeEvent<HTMLInputElement> | { target: { value: string } }) => void;
};

export function SearchInput({ value, onChange, style, className, ...rest }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <span className={`search-box${className ? ` ${className}` : ''}`} style={style}>
      <input ref={ref} {...rest} value={value} onChange={onChange} />
      {value !== '' && (
        <button
          type="button"
          className="search-clear"
          aria-label="Clear search"
          title="Clear search"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            onChange({ target: { value: '' } });
            ref.current?.focus();
          }}
        >
          ✕
        </button>
      )}
    </span>
  );
}
