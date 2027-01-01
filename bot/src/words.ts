/** Small text helpers the bot's messages and files share. */

/** At most `n` letters, with "…" when something was cut off. */
export const cut = (t: string, n = 100) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
export const oneLine = (t: string) => t.replace(/\s+/g, ' ').trim();
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** What went wrong, whatever was thrown. */
export const errorText = (e: unknown) => String((e as Error)?.message ?? e);
