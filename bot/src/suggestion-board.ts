/**
 * The suggestions forum in #mod-channel: the 👍 on finished posts, `/suggestions`, `/clear-suggestions`, `/leaderboard`, `/credit`, and
 * the leaderboard's own message. What counts is decided in suggestions-done.ts and leaderboard.ts; the forum is read in suggestions-discord.ts.
 */
import { type ButtonInteraction, type Message, MessageFlags, type StringSelectMenuInteraction } from 'discord.js';
import type { BotContext, Reporter, Say } from './bot-context';
import type { CommandCall } from './commands';
import { creditCommand, leaderboardDetails, leaderboardReport, leaderboardView, standings, syncLeaderboard } from './leaderboard';
import { discordLeaderboard, namesOf, showLeaderboard } from './leaderboard-discord';
import { type SuggestionDeps, exportSuggestions } from './suggestions-discord';
import { CLEAR, type ClearList, clearTicked, clearView, isDoneReply, newClearList, setTicks } from './suggestions-done';

export class SuggestionBoard {
  constructor(private ctx: BotContext, private tell: Reporter) {}

  // ------------------------------------------------------------------ finished posts

  /** A shipped suggestion's "Done!" reply (it comes from a webhook, which counts as a bot). Null: it's another message. */
  onMessage(m: Message): Promise<void> | null {
    const forum = this.ctx.suggestionsForum;
    if (!forum || !isDoneReply(m) || !forum.has(m.channel as { parentId?: string | null })) return null;
    return forum
      .markFinished(m)
      .catch((e) => this.tell.error('marking a finished suggestion', e))
      .then(() => this.updateLeaderboard());
  }

  /** Open `/clear-suggestions` lists, by the message showing them. A restart forgets them, and then nothing is deleted. */
  private clearLists = new Map<string, ClearList>();

  /** Marks posts whose "Done!" reply came before this feature or while the bot was off. */
  async catchUpSuggestions(): Promise<void> {
    const r = await this.ctx.suggestionsForum?.catchUp();
    if (r?.marked) await this.tell.mod(`${this.ctx.cfg.suggestions.done_emoji} Marked ${r.marked} finished suggestion${r.marked === 1 ? '' : 's'} in the forum.`);
    for (const f of r?.failed ?? []) await this.tell.error('marking finished suggestions', f);
  }

  /** `/clear-suggestions`: shows the finished posts; nothing is deleted before the button is pressed. */
  async listFinished(userId: string, say: Say): Promise<void> {
    const forum = this.ctx.suggestionsForum;
    if (!forum) return void (await say({ content: "The suggestions forum isn't set up yet (SUGGESTIONS_FORUM_ID in /etc/og-bot/env)." }));
    await this.catchUpSuggestions();
    const found = await forum.finished();
    if (!found.length) return void (await say({ content: `No finished suggestions: no post has my ${this.ctx.cfg.suggestions.done_emoji}.` }));
    const list = newClearList(userId, found);
    const sent = await say(clearView(list));
    this.clearLists.set((sent as Message).id, list);
  }

  /** The menus and buttons under a `/clear-suggestions` list. */
  async onClear(i: ButtonInteraction | StringSelectMenuInteraction): Promise<void> {
    if (!this.ctx.modChannelId || i.channelId !== this.ctx.modChannelId) return;
    const list = this.clearLists.get(i.message.id);
    const forum = this.ctx.suggestionsForum;
    if (!list || !forum) return void (await i.update({ content: 'This list is out of date and nothing was deleted. Type `/clear-suggestions` again.', components: [] }));
    if (i.user.id !== list.userId) return void (await i.reply({ content: 'Only the person who typed the command can use this list.', flags: MessageFlags.Ephemeral }));
    if (i.isStringSelectMenu()) {
      setTicks(list, Number(i.customId.split(':').at(-1)), i.values);
      return void (await i.update({ ...clearView(list), allowedMentions: { parse: [] } } as never));
    }
    // Gone from here on, so a second press can't start again.
    this.clearLists.delete(i.message.id);
    if (i.customId === CLEAR.cancel) return void (await i.update({ content: 'Cancelled, nothing was deleted.', components: [] }));
    await i.update({ content: `Deleting ${list.ticked.size}…`, components: [] });
    // Remember who wrote them first: Discord forgets once they're gone.
    await this.updateLeaderboard();
    const content = await clearTicked(list, (id) => forum.remove(id));
    await i.message.edit({ content, allowedMentions: { parse: [] } });
  }

  // ------------------------------------------------------------------ suggestion leaderboard

  private boardWork: Promise<void> = Promise.resolve();

  /** Counts again and updates the message in the leaderboard channel. One at a time; a failure goes to #mod-channel. */
  updateLeaderboard(): Promise<void> {
    this.boardWork = this.boardWork.then(() => this.countAndShow()).catch((e) => this.tell.error('updating the suggestion leaderboard', e));
    return this.boardWork;
  }

  private boardSkips() {
    const s = this.ctx.cfg.suggestions;
    return s.leaderboard.include_owner ? [] : s.reviewer_ids;
  }

  private async countAndShow(): Promise<void> {
    const forum = this.ctx.suggestionsForum;
    if (!forum) return;
    const { store, client, cfg } = this.ctx;
    const s = cfg.suggestions;
    try {
      await syncLeaderboard(store, discordLeaderboard(client, forum, s.reviewer_ids, s.leaderboard.count_owner_thumb), s.reviewer_ids);
    } catch (e) {
      const denied = (e as { code?: number }).code === 50013;
      await this.tell.error('checking deleted suggestions', denied ? 'I need the **View Audit Log** permission (Server Settings > Roles > my role)' : e);
    }
    const channelId = store.get('leaderboard:channel');
    if (!channelId) return;
    const list = standings(store, this.boardSkips());
    const top = list.slice(0, s.leaderboard.show);
    const names = await namesOf(client, forum.id, top.map((x) => x.userId));
    const key = `leaderboard:message:${channelId}`;
    store.set(key, await showLeaderboard(client, channelId, store.get(key), leaderboardView(list, names, s.leaderboard.show, Date.now())));
  }

  /** A post was deleted. Discord writes its audit log a moment later. */
  onThreadDelete(channel: { parentId?: string | null }): void {
    if (this.ctx.suggestionsForum?.has(channel)) setTimeout(() => void this.updateLeaderboard(), 5000);
  }

  /** `/leaderboard …` and `/credit …`. */
  async leaderboardCommand({ name, sub, opts }: CommandCall, say: Say): Promise<void> {
    const { store, client, suggestionsForum: forum } = this.ctx;
    if (!forum) return void (await say({ content: "The suggestions forum isn't set up yet (SUGGESTIONS_FORUM_ID in /etc/og-bot/env)." }));
    if (name === 'credit') {
      const r = creditCommand(sub, opts, store);
      await say({ content: r.text });
      if (r.changed) await this.updateLeaderboard();
      return;
    }
    if (sub === 'channel') store.set('leaderboard:channel', opts.channel!);
    await this.updateLeaderboard();
    const ids = [...new Set([...store.suggestions().flatMap((p) => (p.approved && p.author_id ? [p.author_id] : [])), ...store.suggestionExtras().map((e) => e.user_id)])];
    const names = await namesOf(client, forum.id, ids);
    const parts = sub === 'all' ? leaderboardDetails(store, this.boardSkips(), names) : leaderboardReport(store, this.boardSkips(), names, store.get('leaderboard:channel'));
    for (const content of parts) await say({ content });
  }

  // ------------------------------------------------------------------ suggestions file (/suggestions)

  /** `/suggestions`. */
  exportFile(say: Say): Promise<void> {
    return exportSuggestions(this.suggestionDeps(say));
  }

  /** The same file as `/suggestions`, for deploy/ask.sh on the server: nothing is posted. */
  async copySuggestions(say: (a: { content: string; files?: { name: string; data: Buffer }[] }) => Promise<void>): Promise<void> {
    await exportSuggestions({ ...this.suggestionDeps(async () => {}), mod: { send: (m) => say({ content: m.content.replace(/^(<@\d+> ?)+/, ''), files: m.files }) } });
  }

  private suggestionDeps(say: Say): SuggestionDeps {
    return {
      cfg: this.ctx.cfg.suggestions,
      forum: this.ctx.suggestionsForum ?? null,
      mod: { send: (msg) => say({ content: msg.content, files: (msg.files ?? []).map((f) => ({ attachment: f.data, name: f.name })), allowedMentions: { parse: [], users: msg.ping ?? [] } }) },
      botId: this.ctx.client.user?.id ?? '',
      fetchBytes: this.ctx.fetchBytes,
    };
  }
}
