// @vitest-environment jsdom
/**
 * Number boxes (user, 2026-11-24): the last digit can be erased (an empty box shows a warning and keeps its number
 * until something is typed), "." and "," are the decimal point, and "." or "," typed first becomes "0.".
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { NumInput, parseNumber, tidyNumber } from '../../src/ui/components/NumInput';

afterEach(cleanup);

function Box({ start = 1, allowEmpty = false, clampMin }: { start?: number; allowEmpty?: boolean; clampMin?: number }) {
  const [v, setV] = useState<number | undefined>(start);
  return (
    <>
      <NumInput aria-label="n" allowEmpty={allowEmpty} value={v} onChange={(e) => setV(e.target.value === '' ? undefined : clampMin !== undefined ? Math.max(clampMin, Number(e.target.value)) : Number(e.target.value))} />
      <span data-testid="v">{String(v)}</span>
    </>
  );
}
const box = () => screen.getByLabelText('n') as HTMLInputElement;
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });

describe('tidy and parse', () => {
  it('commas are decimal points; a leading point gets a 0', () => {
    expect(tidyNumber(',5')).toBe('0.5');
    expect(tidyNumber('.')).toBe('0.');
    expect(tidyNumber(',')).toBe('0.');
    expect(tidyNumber('1,25')).toBe('1.25');
    expect(tidyNumber('1.2.3')).toBe('1.23');
    expect(tidyNumber('-3')).toBe('-3');
    expect(tidyNumber('12a')).toBe('12');
  });
  it('unfinished text is no number yet', () => {
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('-')).toBeNull();
    expect(parseNumber('0.')).toBe(0);
    expect(parseNumber('2.5')).toBe(2.5);
  });
});

describe('a number box', () => {
  it('1 → 5: erase the 1 (the box may be empty, with a warning, keeping 1), then type 5', () => {
    render(<Box clampMin={1} />);
    type('');
    expect(box().value).toBe('');
    expect(box().className).toMatch(/num-warn/);
    expect(box().title).toMatch(/Empty/);
    expect(screen.getByTestId('v').textContent).toBe('1');
    type('5');
    expect(box().value).toBe('5');
    expect(box().className).not.toMatch(/num-warn/);
    expect(screen.getByTestId('v').textContent).toBe('5');
  });

  it('left empty: back to the kept number when the box is left', () => {
    render(<Box start={3} />);
    type('');
    fireEvent.blur(box());
    expect(box().value).toBe('3');
  });

  it('decimals with a dot or a comma, and a leading comma', () => {
    render(<Box start={0} />);
    type(',');
    expect(box().value).toBe('0.');
    type('0.5');
    expect(screen.getByTestId('v').textContent).toBe('0.5');
    type('1,75');
    expect(box().value).toBe('1.75');
    expect(screen.getByTestId('v').textContent).toBe('1.75');
  });

  it('optional fields pass an empty box on, without a warning', () => {
    render(<Box allowEmpty />);
    type('');
    expect(screen.getByTestId('v').textContent).toBe('undefined');
    expect(box().className).not.toMatch(/num-warn/);
  });

  it('arrow keys step it', () => {
    render(<Box start={2} />);
    fireEvent.keyDown(box(), { key: 'ArrowUp' });
    expect(screen.getByTestId('v').textContent).toBe('3');
  });
});
