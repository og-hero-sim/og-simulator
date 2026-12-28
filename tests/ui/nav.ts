/** Sidebar navigation for UI tests (user, 2026-12-12: the sidebar replaced the top tabs). */
import { fireEvent, screen, within } from '@testing-library/react';

const side = () => within(screen.getByRole('navigation', { name: 'Sections' }));
const GROUPS: Record<string, string> = { 'Item editor': 'Developer', Data: 'Developer', 'Monster builder': 'Developer' };

/** Opens Developer in the sidebar if it's closed. */
function openGroup(label: string) {
  const row = side().getByRole('button', { name: label });
  if (row.getAttribute('aria-expanded') !== 'true') fireEvent.click(row);
}

/** Go to a page: Profile, Item editor, Data, or Build / Battle / Optimize of the current mode (or of `mode`). */
export function goTo(page: string, mode?: string) {
  if (page === 'Profile') return fireEvent.click(side().getByRole('button', { name: 'Profile' }));
  const group = GROUPS[page];
  if (group) {
    openGroup(group);
    return fireEvent.click(within(side().getByRole('list', { name: `${group} pages` })).getByRole('button', { name: new RegExp(`^${page}`) }));
  }
  if (mode) fireEvent.click(within(side().getByRole('list', { name: 'Game mode' })).getByRole('button', { name: mode }));
  // Phones: picking a mode closes the menu.
  if (!screen.queryByRole('navigation', { name: 'Sections' })) fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
  fireEvent.click(within(side().getByRole('list', { name: 'Pages' })).getByRole('button', { name: page }));
}

/** The page shown now (its sidebar button's text). */
export const currentPage = (): string => (screen.getByRole('navigation', { name: 'Sections' }).querySelector('[aria-current="page"]')?.textContent ?? '').replace(/\d+$/, '');
