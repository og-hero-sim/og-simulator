/** The kinds of battle, and which game modes of the sidebar show them. */
import type { LayoutData } from '../../engine/model';

export type Battle = NonNullable<LayoutData['battle']>;
export type Inline = Exclude<NonNullable<Battle['enemy']>, string>;
export type BattleKind = 'arena' | 'raid' | 'chapter' | 'endless' | 'double_up' | 'sandbox' | 'dummy';

/** The sidebar's game modes (user, 2026-12-12): each opens its own Build, Battle and Optimize pages. */
export type Section = 'chapter' | 'arena' | 'raid' | 'endless' | 'double_up' | 'testing';
/** The kinds of battle each mode's Battle page shows (Testing has two). */
export const SECTION_KINDS: Record<Section, BattleKind[]> = {
  chapter: ['chapter'],
  arena: ['arena'],
  raid: ['raid'],
  endless: ['endless'],
  double_up: ['double_up'],
  testing: ['sandbox', 'dummy'],
};
export const KIND_TEXT: Record<BattleKind, string> = {
  arena: 'Player against player: your build against another build (yours, a copy, or a build code someone shared). Both bags can be rearranged.',
  raid: 'A fixed raid boss for 15 s; when time is up you are defeated. What counts is the damage you deal.',
  chapter: 'Pick a chapter and which of its enemies to fight.',
  endless: "100 rounds with two heroes. The same monster for 4 rounds in a row (a line), 7 lines, then it starts over; monsters get stronger every round.",
  double_up: 'A chapter in 3 lines with two heroes; lines 1 and 3 have the same monster.',
  sandbox: 'Set up anything: the time limit, the enemy, its stats, attacks and items, then fight.',
  dummy: 'An HP sponge that never attacks: see how much damage per second your build does over the time limit.',
};
export const KIND_LABEL: Record<BattleKind, string> = { arena: 'Arena', raid: 'Raid', chapter: 'Chapter', endless: 'Endless Tower', double_up: 'Double Up', sandbox: 'Sandbox', dummy: 'Target dummy' };

const MODE_KIND: Record<string, BattleKind> = { arena: 'arena', raid: 'raid', endless_tower: 'endless', double_up: 'double_up', sandbox: 'sandbox', target_dummy: 'dummy' };
export const kindOf = (b: Battle | undefined): BattleKind => MODE_KIND[b?.mode ?? ''] ?? 'chapter';

export const SECTION_TITLE: Record<Section, string> = { chapter: 'Chapters', arena: 'Arena', raid: 'Raid', endless: 'Endless Tower', double_up: 'Double Up', testing: 'Testing' };
