/** The Hero box's slots in the page tests: who is in one, and picking another from its box of pictures. */
import { fireEvent, screen, within } from '@testing-library/react';

type Label = 'Hero for this build' | 'Second hero';
type Box = Pick<typeof screen, 'getByLabelText'>;
const textOf = (label: Label, root: Box) => root.getByLabelText(label).closest('.hero-pick')!.querySelector('.hero-pick-name')!.textContent!;

/** The name beside the picture, or what stands there while it's empty. */
export const heroIn = (label: Label, root: Box = screen) => textOf(label, root);

/** Picks a hero by name; null = none. */
export function pickHero(label: Label, name: string | null, root: Box = screen) {
  fireEvent.click(within(root.getByLabelText(label)).getByRole('listitem'));
  const box = within(root.getByLabelText(label).closest<HTMLElement>('.slot-host')!);
  fireEvent.click(name === null ? box.getByRole('button', { name: 'No hero' }) : box.getByRole('option', { name }));
  fireEvent.keyDown(window, { key: 'Escape' });
}
