# Monster-data Discord bot

Players send screenshots of the monsters they fight; the bot sorts and crops them, asks Claude to read them, builds
a monster code with a test link (Developer → Monster builder), and keeps a list of the chapters still missing.

## How a submission goes

1. The listing message (in the listing channel) shows every chapter still missing (untouched chapters as ranges,
   partly done ones with their missing waves), with three buttons: **Submit step by step**, **Submit a full chapter**
   and **Check a chapter**.
2. Both submit buttons first ask for the chapter-wave (or just the chapter) and refuse one that's already documented
   or waiting for review, so nobody adds pictures for nothing. Then the bot opens a **private channel** for the
   submission (in the listing channel's category; only the player, the bot and the roles that can see #mod-channel
   can see it).
3. Step by step asks one question at a time, each picture question with an example screenshot (`samples/`; the
   player's name on the victory screen is blurred). Pictures go in as normal messages, then **Done**; **Redo** throws
   away a wrong one. The junk question asks only how many (the bot places junk in random free cells). **I know what I'm
   doing** switches to quick mode: one short outline, every screenshot in one batch, junk typed along (`junk 2`).
   **Submit a full chapter** runs quick mode once per missing wave (gauntlets: once per burst). When a known wave is
   skipped it says so loudly ("we just jumped from wave 5 to wave 7"); at the end it lists the waves it didn't ask
   for, and **Add another wave** takes one more batch. On **Send all**, each batch is read in turn and takes its wave
   from its own victory screen, so a batch in the wrong slot still lands on the right wave.
4. The bot sorts the screenshots itself (battle screen, enemy bag, item card, after-battle screen) by finding the
   bag grid, crops the parts that matter (about 5 times fewer image tokens), and sends them to Claude.
5. It asks for what it couldn't read (at most twice), then shows the reading with a test link per monster:
   **Looks right** saves it; **Something is wrong** takes a note and new pictures and reads again.
6. Saved chapter-waves drop off the listing, the moderators' channel gets a note (and any 🔎 flags, such as a
   possible misspelling or a wave count that disagrees with `config.yaml`), and the channel is deleted after
   10 minutes. Pictures and trait icons stay on the server.

Gauntlets: tick the box and send the bags of all 4 monsters of the burst. Monsters 1-3 get an estimated power from
the weapon catalogue (card damage ÷ power, learned from every normal submission), marked "estimated"; the 4th
monster's real power checks it.

## Moderators (#mod-channel)

Every saved submission gets a note with **Approve** / **Reject** (then **Undo**). Approved monsters go into
`data/chapter_monsters.yaml` in a pull request the bot opens once a day (`export` in config.yaml); while that PR is open
the bot keeps adding to it. Rejecting frees the chapter-wave for a new submission. Commands, typed in #mod-channel:

- `!pending`: monsters waiting for a call, and approved ones not in a PR yet
- `!pr`: make or update the data PR now
- `!approve 12` / `!reject 12`: the buttons, by submission number
- `!texts`, `!text <name>`, `!text <name> = <new text>`, `!text <name> reset`: view and change every popup and question
  text (kept in the bot's database, so updates don't undo them)

## Suggestions forum (`!suggestions`)

Type `!suggestions` in #mod-channel. The bot lists every post in the suggestions forum that neither you nor the bot
has reacted to, one message per post (20 at most per run), each with **Add to handoff** (the default), **Skip this
time** and **Delete post**. **Make handoff** then:

- deletes the posts marked Delete (for good),
- reacts 📥 on the added posts, so the next run skips them (skipped posts come back next run),
- has Claude **Opus** (`suggestions.model` in config.yaml; monster reading keeps `claude.model`) read the added posts
  and their pictures and write notes (what's asked, open questions, size, duplicates, an order),
- posts `suggestions-handoff-<date>.md`: upload it to the Claude project (or paste it) and say "build these".

**Cancel** changes nothing. When a PR ships a suggestion, its description lists the post under `## Suggestions` and a
GitHub Action replies in that post on merge (`.github/workflows/discord-suggestion-replies.yml`).

## Rules and settings

All rules are in [`config.yaml`](config.yaml): waves per chapter, boss rush and gauntlet chapters, the 25-chapter
cycles, crop positions (in bag cells, so any screen size works), the Claude model and its prices (for the `!usage` estimate; the spending cap is in the Anthropic dashboard).
Secrets are never in the repo: they live in `/etc/og-bot/env` on the server.

## Server setup (Oracle Ampere, Ubuntu 24.04)

After the runbook's base setup (updates, swap, Node 22):

```bash
curl -fsSLO https://raw.githubusercontent.com/og-hero-sim/og-simulator/main/bot/deploy/install.sh
sudo bash install.sh
sudo nano /etc/og-bot/env      # fill in the four values below
sudo systemctl restart og-bot
journalctl -u og-bot -f        # "Logged in as …" means it works
```

`/etc/og-bot/env`:

| Name | What |
| --- | --- |
| `DISCORD_TOKEN` | Bot token (Discord developer portal → Bot → Reset Token) |
| `ANTHROPIC_API_KEY` | Claude API key (console.anthropic.com → API keys); set a spend limit there too |
| `LISTING_CHANNEL_ID` | The channel for the listing (right-click → Copy Channel ID, with Developer Mode on) |
| `MOD_CHANNEL_ID` | Optional: a private channel for saved submissions and flags |
| `SUGGESTIONS_FORUM_ID` | Optional: the suggestions forum channel, for `!suggestions`. The bot needs View Channel, Read Message History, Add Reactions and Manage Threads (to delete posts) there. |
| `SUGGESTIONS_REVIEWER_IDS` | Optional: Discord user ids (comma-separated) whose reaction on a suggestion means it's already handled |
| `GITHUB_TOKEN` | Optional: a fine-grained token for this repo only, with Contents and Pull requests read/write. Lets the bot open data PRs. |

What install.sh sets up:

- `og-bot.service`: the bot, as the `ogbot` user, data in `/var/lib/og-bot` (SQLite, pictures, trait icons).
- `og-bot-update.timer`: every 5 minutes, checks `main` on GitHub; on a new commit it installs, runs the bot's
  tests, restarts, and goes back to the old commit if the tests fail or the bot doesn't come up within 90 s.
- `og-bot-backup.timer`: nightly copy of the database and pictures to `/var/lib/og-bot/backups` (14 days).
  For a copy off the server, turn on Oracle's boot volume backup policy (Bronze is free within the limits).

## Discord setup

- Developer portal → Bot: turn on **Message Content Intent** (the bot reads answers in its channels).
- Invite link (Manage Channels, View Channel, Send Messages, Embed Links, Attach Files, Read History):
  `https://discord.com/oauth2/authorize?client_id=1581451420878635168&scope=bot&permissions=117776`
  Manage Channels lets it create and delete one private channel per submission.
- Listing channel: players should be able to see it and press buttons, but not post (so the listing stays put).

## Tests

`npm test` at the repo root runs them (with `npm ci --prefix bot` done once). They use real phone screenshots
(`tests/fixtures`) and a stand-in for Claude, so they cost nothing.
