// @vitest-environment jsdom
/** A reload opens the page you were on (Discord suggestion, 2027-01-02). */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useNavigation } from '../../src/ui/app/useNavigation';
import { DEFAULT_SETTINGS } from '../../src/ui/settings';

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
});
const open = () => renderHook(() => useNavigation(DEFAULT_SETTINGS));

describe('the page after a reload', () => {
  it('is the Build page on a first visit, and the last one after that, lit up in the sidebar', () => {
    const first = open();
    expect(first.result.current.tab).toBe('bag');
    act(() => first.result.current.setTab('puzzle'));
    first.unmount();
    const again = open();
    expect(again.result.current.tab).toBe('puzzle');
    expect(again.result.current.section).toBe('puzzle');
  });

  it('a puzzle link still opens its puzzle, and an unknown page the Build page', () => {
    localStorage.setItem('og-sim/page', 'battle');
    window.history.replaceState(null, '', '/#puzzle=arena');
    expect(open().result.current.tab).toBe('puzzle');
    window.history.replaceState(null, '', '/');
    localStorage.setItem('og-sim/page', 'gone');
    expect(open().result.current.tab).toBe('bag');
  });
});
