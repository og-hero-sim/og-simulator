// @vitest-environment jsdom
/** An item just put in: a docked Item box shows it at once, a floating one stays out of the way. */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { itemBoxContents } from '../../src/ui/app/ItemBox';
import { useItemBox } from '../../src/ui/app/useItemBox';
import { useSelection } from '../../src/ui/app/useSelection';

const putIn = (docked: boolean) => {
  const { result } = renderHook(() => {
    const selection = useSelection();
    return { selection, box: useItemBox({ mobile: false, docked, setSelected: selection.setSelected }) };
  });
  act(() => {
    result.current.box.hushRow('rock');
    result.current.box.selectPlaced('rock#1');
  });
  return itemBoxContents(result.current.selection, result.current.box, ((key: string) => ({ key })) as unknown as Parameters<typeof itemBoxContents>[2]).map((c) => c.key);
};

describe('an item just put in', () => {
  it('shows its details at once where the box has a place of its own (Discord suggestion, 2027-01-02)', () => {
    expect(putIn(true)).toEqual(['rock#1']);
  });
  it('opens no floating box (user, 2026-12-14: "dont show item details when im just tryna place an item")', () => {
    expect(putIn(false)).toEqual([]);
  });
});
