/**
 * Secrets and server settings, from the environment only (on the server: /etc/og-bot/env, readable by the bot's user
 * alone). Never put these in the repo or config.yaml.
 */
interface Env {
  discordToken: string;
  anthropicKey: string;
  /** The channel with the listing and the submit buttons (private threads open under it). */
  listingChannelId: string;
  /** Optional: where saved submissions, flags and budget warnings go. */
  modChannelId: string | null;
  dataDir: string;
  gameDataDir: string;
  /** Optional: the address and token that wake Claude for the ask-claude channel and the suggestions forum (deploy/set-claude-wake.sh). */
  claudeWake: { url: string; token: string } | null;
  /** Optional: a GitHub token that can push branches and open PRs (approved monsters → data PRs). */
  githubToken: string | null;
  /** Optional: the suggestions forum channel, for `/suggestions`. */
  suggestionsForumId: string | null;
  /** Optional: the owner's Discord user ids, to mark their messages in the `/suggestions` file. Here, not in the public repo. */
  suggestionsReviewerIds: string[];
}

export function readEnv(env: NodeJS.ProcessEnv = process.env): Env {
  const need = (k: string) => {
    const v = env[k]?.trim();
    if (!v) throw new Error(`Missing ${k} (set it in /etc/og-bot/env).`);
    return v;
  };
  const [wakeUrl, wakeToken] = [env.CLAUDE_WAKE_URL?.trim(), env.CLAUDE_WAKE_TOKEN?.trim()];
  return {
    claudeWake: wakeUrl && wakeToken ? { url: wakeUrl, token: wakeToken } : null,
    discordToken: need('DISCORD_TOKEN'),
    anthropicKey: need('ANTHROPIC_API_KEY'),
    listingChannelId: need('LISTING_CHANNEL_ID'),
    modChannelId: env.MOD_CHANNEL_ID?.trim() || null,
    dataDir: env.BOT_DATA_DIR?.trim() || '/var/lib/og-bot',
    githubToken: env.GITHUB_TOKEN?.trim() || null,
    suggestionsForumId: env.SUGGESTIONS_FORUM_ID?.trim() || null,
    suggestionsReviewerIds: (env.SUGGESTIONS_REVIEWER_IDS ?? '').split(/[\s,]+/).filter((id) => /^\d{5,25}$/.test(id)),
    gameDataDir: env.GAME_DATA_DIR?.trim() || new URL('../../data', import.meta.url).pathname,
  };
}
