/** Sidebar navigation for UI tests (user, 2026-12-12: the sidebar replaced the top tabs). */
import { fireEvent, screen, within } from '@testing-library/react';

const side = () => within(screen.getByRole('navigation', { name: 'Sections' }));
const GROUPS: Record<string, string> = { 'Item editor': 'Developer', Data: 'Developer', 'Monster builder': 'Developer' };

/** Opens a mode's (or Developer's) group in the sidebar if it's closed. */
function openGroup(label: string) {
  const row = side().getByRole('button', { name: label });
  if (row.getAttribute('aria-expanded') !== 'true') fireEvent.click(row);
}

/** Go to a page: Profile, Item editor, Data, or Build / Battle / Optimize of the current mode (or of `mode`). */
export function goTo(page: string, mode?: string) {
  if (page === 'Profile') return fireEvent.click(side().getByRole('button', { name: 'Profile' }));
  const group = GROUPS[page] ?? mode;
  if (group) {
    openGroup(group);
    return fireEvent.click(within(side().getByRole('list', { name: `${group} pages` })).getByRole('button', { name: new RegExp(`^${page}`) }));
  }
  const current = side().getAllByRole('list').find((l) => l.getAttribute('aria-label')?.endsWith(' pages') && within(l).queryByRole('button', { name: page }) && l.closest('li')?.querySelector('.side-item.current'));
  const list = current ?? side().getAllByRole('list').find((l) => l.getAttribute('aria-label')?.endsWith(' pages') && within(l).queryByRole('button', { name: page }))!;
  fireEvent.click(within(list).getByRole('button', { name: page }));
}

/** The page shown now (its sidebar button's text). */
export const currentPage = (): string => (screen.getByRole('navigation', { name: 'Sections' }).querySelector('[aria-current="page"]')?.textContent ?? '').replace(/\d+$/, '');
