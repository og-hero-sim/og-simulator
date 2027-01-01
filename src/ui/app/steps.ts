/** The phone view's steps: one section at a time, in order. */

/** Phones (user, 2026-10-20): one section at a time, in this order, with Back / Next. */
export const STEPS = [
  { id: 'profile', label: 'Profile', tab: 'profile' },
  { id: 'hero', label: 'Hero & blessings', tab: 'bag' },
  { id: 'gear', label: 'Gear', tab: 'bag' },
  { id: 'pets', label: 'Pets', tab: 'bag' },
  { id: 'skins', label: 'Skins', tab: 'bag' },
  { id: 'opponent', label: 'Opponent', tab: 'battle' },
  { id: 'items', label: 'Items & bag', tab: 'bag' },
  { id: 'fight', label: 'Fight', tab: 'battle' },
] as const;
export type StepId = (typeof STEPS)[number]['id'];
