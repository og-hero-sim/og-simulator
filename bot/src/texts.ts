/**
 * Every player-facing popup and question text, by key, so moderators can change them from #mod-channel
 * (`!text <key> = …`) without a code change. Changes are kept in the bot's database and survive restarts and
 * updates; `!text <key> reset` goes back to the default below.
 */

export interface TextDef {
  text: string;
  /** Discord's limit for this spot. */
  max: number;
  /** Where it shows, for the moderators. */
  where: string;
}

const lines = (...l: string[]) => l.join('\n');

export const DEFAULT_TEXTS = {
  'popup.chapter.label': { text: 'Chapter and round', max: 45, where: 'Chapter and round popup: box title' },
  'popup.chapter.hint': { text: "Like 66-1 (chapter 66, round 1). It's at the top of the game screen.", max: 100, where: 'Chapter and round popup: hint' },
  'ask.chapter': { text: "Which **chapter and round**? Type it like `66-1`. It's at the top of the game screen.", max: 1800, where: 'Step by step: round question' },
  'ask.gauntlet': { text: 'Is this a **gauntlet**? (4 monsters in a row, 1-minute timer.)', max: 1800, where: 'Step by step: gauntlet question (Yes / No buttons)' },
  'ask.enemy': {
    text: lines(
      '**Step 1: the enemy bag** (before the fight)',
      '• Tap the **bag icon** next to the enemy. Screenshot.',
      '• Tap each modifier icon (top left of the bag). Screenshot each one.',
      '[gauntlet] • All 4 monsters.',
      "Don't crop. Then press **Done**.",
    ),
    max: 1800,
    where: 'Step by step: step 1',
  },
  'ask.items': {
    text: lines(
      '**Step 2: every item**',
      '• Tap an item in the enemy bag. Screenshot.',
      '• Every item, no junk.',
      'Then press **Done**. No items? Press **No items**.',
    ),
    max: 1800,
    where: 'Step by step: step 2',
  },
  'ask.victory': {
    text: lines(
      '**Step 3: the victory screen**',
      '• Win the fight. Tap **View Backpack** (top right). Screenshot.',
      '[gauntlet] • After the 4th monster.',
      'Then press **Done**.',
    ),
    max: 1800,
    where: 'Step by step: step 3',
  },
  'ask.all': {
    text: lines(
      'Send all screenshots of this round (any order), then press **Done**:',
      '• **Enemy bag** (bag icon next to the enemy, before the fight) + each modifier icon',
      '• **Every item** (tap it in the enemy bag), no junk',
      '• **Victory screen** (win, tap **View Backpack**)',
      '[gauntlet] • All 4 monsters; victory screen after the 4th.',
      'Type the **number** of junk items, like `junk 2`.',
    ),
    max: 1800,
    where: 'Quick mode ("I know what I\'m doing"): the outline',
  },
  'ask.batch': {
    text: lines(
      'Send all screenshots of this round (any order), then press **Next**:',
      '• Enemy bag + each modifier • every item (no junk) • victory screen (View Backpack)',
      '[gauntlet] • All 4 monsters of this line; victory screen after the 4th.',
      'Type the **number** of junk items, like `junk 2`.',
    ),
    max: 1800,
    where: 'Full chapter: each round',
  },
  'ask.junk': { text: '**Last step:** type the **number** of junk items in the enemy bag, like `2`. None? Press **None (0)**.', max: 1800, where: 'Step by step: junk question' },
  'ask.fix': { text: "What's wrong? Type it, and send better screenshots if you have them. Then press **Done** and I'll read it again.", max: 1800, where: 'After "Something is wrong"' },
} satisfies Record<string, TextDef>;

export type TextKey = keyof typeof DEFAULT_TEXTS;
export const TEXT_KEYS = Object.keys(DEFAULT_TEXTS) as TextKey[];
export const isTextKey = (k: string): k is TextKey => k in DEFAULT_TEXTS;

let overrides: Partial<Record<TextKey, string>> = {};

/** The text shown now: the moderators' version if there is one, else the default. */
export function txt(key: TextKey): string {
  return overrides[key] ?? DEFAULT_TEXTS[key].text;
}

/** Lines starting with [gauntlet] only show in a gauntlet submission (owner: no gauntlet talk otherwise). */
export function forGauntlet(text: string, gauntlet: boolean): string {
  return text
    .split('\n')
    .flatMap((l) => (l.startsWith('[gauntlet]') ? (gauntlet ? [l.replace(/^\[gauntlet\]\s*/, '')] : []) : [l]))
    .join('\n');
}

export function setOverrides(o: Partial<Record<string, string>>) {
  overrides = Object.fromEntries(Object.entries(o).filter(([k, v]) => isTextKey(k) && typeof v === 'string')) as Partial<Record<TextKey, string>>;
}

export function getOverrides(): Partial<Record<TextKey, string>> {
  return { ...overrides };
}

/** Why this text can't be used there, or null. */
export function checkText(key: TextKey, text: string): string | null {
  const t = text.trim();
  if (!t) return 'The text is empty.';
  const max = DEFAULT_TEXTS[key].max;
  if (t.length > max) return `Too long: ${t.length} characters, Discord allows ${max} here.`;
  if (key.startsWith('popup.') && t.includes('\n')) return 'Popup texts must be one line.';
  return null;
}
