/**
 * A suggestion made while talking in #ask-claude, posted in the forum for the player (owner, 2027-01-02: "without the user having
 * to go make a post"). Such a post belongs to the bot on Discord, so its first line says whose idea it is. This is the one place
 * that writes and reads that line: the forum check, the leaderboard and pings go by it. It links the player's profile, because a
 * mention would show as a ping. Only trust it in a message of the bot itself.
 */
const LINE = /^\*\*Suggested by \[[^\]]*\]\(<https:\/\/discord\.com\/users\/(\d+)>\)\*\*/;

export const creditLine = (name: string, id: string): string =>
  `**Suggested by [${name.replace(/[[\]()<>*_~`|@\\\s]+/g, ' ').trim() || 'a player'}](<https://discord.com/users/${id}>)**`;

/** The id of the player a post of ours was made for, or null. */
export const suggestedBy = (content: string): string | null => LINE.exec(content)?.[1] ?? null;
