# Overgeared Hero Simulator bot

One Discord bot for everything around the simulator: chapter monsters from screenshots, the suggestions forum, video
submissions, the [placement and arena puzzles](#placement-puzzles) and the [build ladder](#build-ladder).

**Chapter monsters.** Players send screenshots of the monsters they fight; the bot sorts and crops them, asks Claude to read them, builds
a monster code with a test link (Developer → Monster builder), and keeps a list of the chapters still missing.

## How a submission goes

1. The listing message (in the listing channel) shows every chapter still missing (untouched chapters as ranges,
   partly done ones with their missing rounds), with three buttons: **Submit step by step**, **Submit a full chapter**
   and **Check a chapter**.
2. Both submit buttons first ask for the chapter and round (or just the chapter) and refuse one that's already documented
   or waiting for review, so nobody adds pictures for nothing. Then the bot opens a **private thread** for the
   submission under the listing channel (only the player, the bot and moderators with Manage Threads there can see it).
3. Step by step asks one question at a time, each picture question with an example screenshot (`samples/`; the
   player's name on the victory screen is blurred). Pictures go in as normal messages, then **Done**; **Redo** throws
   away a wrong one. The junk question asks only how many (the bot places junk in random free cells). **I know what I'm
   doing** switches to quick mode: one short outline, every screenshot in one batch, junk typed along (`junk 2`).
   **Submit a full chapter** runs quick mode once per missing round (gauntlets: once per burst). When a known round is
   skipped it says so loudly ("we just jumped from round 5 to round 7"); at the end it lists the rounds it didn't ask
   for, and **Add another round** takes one more batch. On **Send all**, each batch is read in turn and takes its round
   from its own victory screen, so a batch in the wrong slot still lands on the right round.
4. The bot sorts the screenshots itself (battle screen, enemy bag, item card, after-battle screen) by finding the
   bag grid, crops the parts that matter (about 5 times fewer image tokens), and sends them to Claude.
5. It asks for what it couldn't read (at most twice), then shows the reading with a test link per monster:
   **Looks right** saves it; **Something is wrong** takes a note and new pictures and reads again.
6. Saved rounds drop off the listing, the moderators' channel gets a note (and any 🔎 flags, such as a
   possible misspelling or a round count that disagrees with `config.yaml`), and the thread is deleted after
   10 minutes. Pictures and trait icons stay on the server.

Gauntlets: tick the box and send the bags of all 4 monsters of the burst. Monsters 1-3 get an estimated power from
the weapon catalogue (card damage ÷ power, learned from every normal submission), marked "estimated"; the 4th
monster's real power checks it.

## Moderators (#mod-channel)

Every saved submission gets a note with **Approve** / **Reject** (then **Undo**). Approved monsters go into
`data/chapter_monsters.yaml` in a pull request the bot opens once a day (`export` in config.yaml); while that PR is open
the bot keeps adding to it. Rejecting frees the round for a new submission.

**Commands** are slash commands: type `/` in #mod-channel, pick one, and Discord suggests what goes in each box (waiting
monsters, submissions, text names, suggestion posts). `/help` lists them all. They only work in #mod-channel, and only
people with Manage Threads see them; change that in Server Settings > Integrations > the bot.

- `/pending`: monsters waiting for a call, and approved ones not in a PR yet
- `/pr`: make or update the data PR now
- `/approve` / `/reject`: the buttons, for a monster picked from the list; `/approve` can also take every waiting one
- `/ticket`, `/retry`: look at a submission again, or read it again from its saved screenshots
- `/usage`: the Claude model and its cost per month, week or day
- `/texts`, `/text show`, `/text change`, `/text reset`: view and change every popup and question
  text (kept in the bot's database, so updates don't undo them)

## Suggestions forum (`/suggestions`)

Type `/suggestions` in #mod-channel. The bot copies the suggestions forum into `suggestions-<date>.zip`: every unfinished
post, every message with who sent it, and every picture. Download it and send it to the Claude project, which does the
reading. The bot uses no Claude tokens for this.

- The owner's messages (`SUGGESTIONS_REVIEWER_IDS`) are marked `[OWNER]`.
- When the file is done, the message with it (the last one, if there are several parts) pings the owner.
- Posts the owner or the bot already reacted to come last, under "Posts marked before".
- Pictures over Discord's size limit for one file go into `-part2.zip` and so on (`suggestions.max_file_mb`).
- Anything that could not be copied is listed in the bot's message and at the top of `suggestions.md`.

When a PR ships a suggestion, its description lists the post under `## Suggestions` (more posts with the same reply can follow a link by their ids) and a
GitHub Action replies in that post on merge (`.github/workflows/discord-suggestion-replies.yml`).

**Finished posts.** When that "Done!" reply arrives, the bot reacts 👍 to the post (`suggestions.done_emoji`). Only the
bot's own 👍 means finished: anyone else's doesn't count. The bot catches up on replies it missed when it starts and before
each command. Took its 👍 off a post? It stays off until the suggestion ships again.

- `/suggestions` leaves finished posts out.
- `/clear-suggestions` lists them, all ticked. Untick the ones to keep, then **Delete**. Nothing is deleted before that,
  only the person who typed the command can press it, and deleted posts can't be brought back.

**Leaderboard.** `/leaderboard channel` shows how many suggestions each player had approved, in one message the bot keeps
up to date. A suggestion counts when it's finished (the bot's 👍), has the owner's 👍, or was deleted by the owner
(`suggestions.leaderboard` in config.yaml). The owner's own suggestions are left out.

- The bot remembers every post and its author, so deleting posts doesn't change the count.
- Posts deleted before the bot kept count come from Discord's audit log, which goes back 45 days and needs the
  **View Audit Log** permission.
- `/leaderboard all` lists every player with every suggestion that counts for them.
- `/leaderboard totals` shows the totals, and the deleted posts whose author can't be found. Fix those with
  `/credit post` or `/credit nobody`. `/credit extra` adds older ones.

## Video submissions

Players post recordings and stat screenshots in the **video-submissions** forum (`videos.forum_name` in config.yaml; the
bot finds it by name, there is nothing to set up on the server). For every new post the bot:

1. waits until no new file has come in for 2 minutes,
2. makes the videos smaller with ffmpeg, so a post with two videos and a few pictures fits in one 19 MB ZIP (a ZIP on its
   own doesn't make a video smaller), and adds `post.txt` with the title, the player and what they wrote,
3. sends the ZIP to #mod-channel and pings the owner (`SUGGESTIONS_REVIEWER_IDS`),
4. reacts ✅ to every message whose files were all sent.

- Files the player adds to the post later are sent as a new ZIP. Files in other people's comments are ignored, and so are
  links to videos on other sites.
- Posts made while the bot was off are picked up when it starts. A download or upload that fails is tried again every hour.
- A post with many videos gets more than one ZIP. The message warns when a long video lost a lot of quality, and names
  any file that couldn't be saved.
- In the forum the bot needs View Channel, Read Message History and Add Reactions (Manage Posts too, to react in a post
  Discord has archived).
- The server installs ffmpeg by itself, a few minutes after the update that brought this.

## Ask Claude

In the #ask-claude channel (owner, 2027-01-02) players with the **Claude Access** role ask about the game, or paste a build code to have it
improved. Everyone can read along. Settings: `ask_claude` in `config.yaml`; code: `bot/src/ask-claude.ts`.

- The bot replies to **every** message at once with a 💭 note, and wakes Claude (see [Waking Claude](#waking-claude)).
- Claude reads the open messages with `npm run ask-claude -- new`, answers each with `npm run ask-claude -- answer`, and the note goes away.
  `npm run optimize-code` improves a build code without the site.
- After a restart the bot gives messages it missed their note.
- A suggestion made there can become a post in the suggestions forum without the player making one (owner, 2027-01-02). Claude offers it, and
  once the player says yes `npm run ask-suggest` makes the post: what should change, the player's own words as a quote, and their pictures and
  videos. The bot owns the post, so its first line says whose idea it is (`bot/src/suggested-by.ts`): the forum check, pings and the
  leaderboard go by that line. Then it's a suggestion like any other.

## Waking Claude

A message in #ask-claude, and a new post or reply in the suggestions forum (owner, 2027-01-02: "I want it to work instantly when a
suggestion is posted"), wake Claude at once. Code: `bot/src/wake.ts`; setting: `claude_wake` in `config.yaml`.

- One address and token (`CLAUDE_WAKE_URL`, `CLAUDE_WAKE_TOKEN`) for both places, and at most one wake-up in a bit over two minutes (30 an hour are allowed). What comes in between waits for the next one.
- Only the name of the place is sent, never what a player wrote.
- Without them, or when a wake-up fails, Claude still comes by on its schedule (#ask-claude every two hours, the forum every four).
- To set it up: `sudo bash /opt/og-bot/repo/bot/deploy/set-claude-wake.sh` on the server.

## Placement puzzles

In Discord and on the site this one is called the **daily random puzzle** (owner, 2026-12-30). Players arrange the same items in a bag on the site's Puzzle page, press **Copy my best for Discord** and send the code with
`/submit` (everyone can use it, in any channel; so is `/builds`, below). The bot uses no Claude tokens for this.

- `/puzzles setup` makes the category, five channels and two roles in `config.yaml` (`puzzles`), and gives the bot its name.
  It shows the full list first and makes nothing before **Create**. It only adds, and renames a channel that still has its old name (`was`). It needs **Manage Channels** and
  **Manage Roles**. Stopped halfway, or a channel deleted? Run it again: it makes what's missing.
- **Score**: the bot fights the entry itself, against Optimize's own arrangement in the same secret fights
  (`bot/src/puzzle-job.ts`, a program of its own so the bot keeps answering). 100 = as good as Optimize. Only the player sees
  the answer; #puzzle-results gets the score without the code, under a heading for each day. Optimize tries about 60 arrangements with 100 fights each,
  which takes minutes on the server, so the bot does it for the daily puzzle right after posting it. The first entry of any
  other puzzle waits for it.
- **Leaderboard**: best score on today's puzzle, and each day's best added up per month. Days are UTC.
- **Trainers**: after each day its best 3 players in the random puzzle and best 3 in the arena puzzle (all leagues together) get the
  Puzzle Trainer role and keep it (`trainer_top`; 0 = only by hand). Days before are caught up on, and a new trainer's earlier
  good entries go to #puzzle-review too. If it fails, #mod-channel is told and the bot tries again after 6 hours.
- **Review**: entries of players with the Puzzle Trainer role go to #puzzle-review when they score `review_from` or more, or
  when the player fills in `wrong` (the simulator scores it wrong). Whoever sees that channel can approve.
- `/puzzles entries` gives the approved codes as a file. They go into `tools/placement/entries.txt`, and
  `npm run train-placement` teaches them to Optimize.
- **Arena puzzles** use the same `/submit`, channels and roles: a code that starts with `OGA1` is a whole build. Every day the
  bot posts one puzzle per league (in #daily-arena-puzzle, or in #daily-random-puzzle until `/puzzles setup` has made that channel), and keeps a second message in #puzzle-leaderboard with a
  board per league and the month. The score is half the target, half the league's other builds, in secret fights; how
  achievable the build is in the shop doesn't change it. Codes carry where the pets' items lie and Venom's or Cecilia's enhanced slots.
  - A build that's in the league already, or that somebody else sent in earlier that day (80% the same items), gets a score
    but doesn't count (`arena.first_finder_only`).
  - **Top builds become opponents**: after each day the 3 best players' builds of every league (`arena.join_per_day`, with
    `arena.join_from` or more; Random is left out) join it with the player's Discord name. The bot opens one pull request to
    `data/arena_builds.yaml`, tells #mod-channel how many builds wait (never a link: nothing in Discord shows a pull request, `bot/src/no-pulls.ts`), and adds the next days' builds to it until it's merged. Closing it drops the
    builds in it. They count from the day after, so a running puzzle never changes. Needs `GITHUB_TOKEN`.
  - Trainers' builds also go to #puzzle-review from `arena.review_from`. `/puzzles entries` gives the approved ones as
    `arena-entries.txt`, to add by hand: put its lines in `tools/arena/entries.txt` and run `npm run arena-builds 0`.
  - `/builds` lists every league's builds, for everyone and in any channel. Picking one (or typing a hero, league or player)
    shows its rating, how achievable it is, gear, pets, links, skins, blessings, auras, starting equipment, items and what it wins against, with a link that
    opens it on the site. Only whoever typed it sees the answer. It shows the builds in the data, not entries still waiting.
- Deleting one of the channels switches the puzzles off until `/puzzles setup` runs again.

## Build ladder

Arena builds that all fight each other on this server, round the clock; the site's Puzzle page shows the results (owner,
2026-12-30). No Claude tokens. Settings: `ladder` in `config.yaml`.

- **Who**: `/ladder` works in #mod-channel, for people with the Administrator permission and the owner (`SUGGESTIONS_REVIEWER_IDS`).
- `/ladder add` takes codes or links from the Puzzle page (with their league's stars and gear) and normal build codes exported
  **with the profile** (with that profile's own stars, rarities and weapon level), several at once with spaces between. It says
  what it had to leave out. **Enter a build** on the site's ladder page writes the command with the HP and ATK picked for it. A build that costs more coins than any run brings in with its Mimic's stars is refused, and one with a realistic score below 5% needs `sure:yes` (SPEC.md, `arena_leagues.yaml`). `plus` puts the weapons at that +x instead. `name` and `player` are optional, and public.
- `/ladder puzzle-builds` adds the arena puzzles' builds, of one league or all, also with `plus`. `/ladder remove` takes one out and gives the command
  that puts it back. Its list has every build, best first, and finds them by place (`#12`), hero, name or player; Discord shows 25 at once, so the last
  line says how many more there are and picking it posts them all. Only a picked build is taken out, never typed text. `/ladder rename` has the same list and gives a build another `name`; without one it's named after what deals its damage again. Its result, its player and its code stay. `/ladder status` shows the ranking, what's left and about how long it takes.
- **Tomorrow's arena puzzles** are drawn from the ladder between `draw_from` and `draw_until` (UTC, `bot/src/arena-draw.ts`; the rules are
  in SPEC.md and `data/arena_leagues.yaml`, `rules.draw`): the top of each weight class fights once with the league's stars, then the target
  and the opponents are drawn and published in `ladder.json` (`days`, the last 8). It waits for new builds until `draw_latest`. `/ladder status`
  says how many builds each league can be drawn from; with fewer than 6 that league plays with the builds in `data/arena_builds.yaml`.
- `bot/ladder-builds.yaml` holds builds that come with an update, such as counters to a day's arena puzzles. The bot adds each
  one once when it starts and says so in #mod-channel; one that's taken out stays out. A build whose code is changed or deleted in the file goes off the ladder at the next start.
- **Fights**: every pair, whatever its stars and gear, gets 100 regular arena fights, half from each side; one that's won every time is decided
  after 50. A new build goes first, and only counts once it has fought everyone. When the new ones are done, #mod-channel gets
  their place and Elo (SPEC.md: 400 points = 10 wins for each loss, the best around 2500), worked out from scratch from all the results.
- **A glitchy build** (its effects loop without end, or its fights crash or finish no battle for `stuck_s` seconds) is taken out at once.
  #mod-channel says why, pings whoever added it and gives the command that puts it back. The other builds go on.
- **The server**: `bot/src/ladder-job.ts` is a program of its own at the lowest priority. It rests between fights to stay at
  `cpu_pct` of the one core, and is gone while there's nothing to fight. Every result is saved in the bot's database at once.
- **After an update** that changes the engine or the data behind fights, everything is fought again, new builds first; the site
  keeps each old result until the new one is in, and says at the top that it's calculating, from the moment the bot has started again (GitHub
  can hold the file back for 5 minutes). #mod-channel gets a message when it starts and one with the new top 10 when it's done. A build that doesn't fit the rules any more goes off the site, and #mod-channel is told.
- **Name, kinds and cost** of each build come from a job of their own (`arena/kinds.ts`, `standings.ts`, `realism.ts`), for a new build first of all, and for
  all of them again after an update that changes fights, prices or the kinds, when nothing else is left to fight. A few seconds each.
- **Publishing**: at most every `publish_min` minutes, and only when something changed, the bot replaces the branch
  `ladder-data` of the repository with one commit holding `ladder.json`. That needs `GITHUB_TOKEN` (Contents: read and write)
  and never starts a deploy. Who added a build isn't in it.

## Asking the bot from the server

`sudo bash /opt/og-bot/repo/bot/deploy/ask.sh suggestions` gets the same files as `/suggestions` without Discord, in
`/var/lib/og-bot/requests/suggestions/`. `ask.sh entries` does the same for the approved puzzle codes.

## Rules and settings

All rules are in [`config.yaml`](config.yaml): rounds per chapter, boss rush and gauntlet chapters, the 25-chapter
cycles, crop positions (in bag cells, so any screen size works), the Claude model and its prices (for the `/usage` estimate; the spending cap is in the Anthropic dashboard).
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
| `SUGGESTIONS_FORUM_ID` | Optional: the suggestions forum channel, for `/suggestions`. The bot needs View Channel, Read Message History, Add Reactions and Manage Posts there; it says in #mod-channel as it starts when one is missing. |
| `SUGGESTIONS_REVIEWER_IDS` | Optional: Discord user ids (comma-separated) whose reaction on a suggestion means it's already handled. The bot pings them when the `/suggestions` file is done |
| `CLAUDE_WAKE_URL`, `CLAUDE_WAKE_TOKEN` | Optional: wake Claude for #ask-claude and the suggestions forum (set with `deploy/set-claude-wake.sh`) |
| `GITHUB_TOKEN` | Optional: a fine-grained token for this repo only, with Contents and Pull requests read/write. Lets the bot open data PRs. |

What install.sh sets up:

- `og-bot.service`: the bot, as the `ogbot` user, data in `/var/lib/og-bot` (SQLite, pictures, trait icons).
- `og-bot-update.timer`: every 5 minutes, checks `main` on GitHub; on a new commit it installs, runs the bot's
  tests, restarts, and goes back to the old commit if the tests fail or the bot doesn't come up within 90 s.
  It tries that commit again after 6 hours or when `main` moves; `sudo rm /var/lib/og-bot/update-failed` makes it try again.
- `og-bot-backup.timer`: nightly copy of the database and pictures to `/var/lib/og-bot/backups` (14 days).
  For a copy off the server, turn on Oracle's boot volume backup policy (Bronze is free within the limits).

## Discord setup

- Developer portal → Bot: turn on **Message Content Intent** (the bot reads answers in its threads).
- Invite link (Manage Channels, Manage Roles, View Audit Log, View Channel, Add Reactions, Send Messages, Embed Links, Attach Files, Read Message History,
  Create Private Threads, Send Messages in Threads, Manage Threads):
  `https://discord.com/oauth2/authorize?client_id=1581451420878635168&scope=bot+applications.commands&permissions=361045806288`
  Manage Threads lets it delete finished threads. Manage Channels and Manage Roles are for `/puzzles setup`, and can go once it has run
  (Manage Channels only when no submission from before 2026-12-24 is still open as a channel). When a permission is missing in the listing channel, the bot says
  which one in #mod-channel as it starts.
- Listing channel: players should be able to see it and press buttons, but not post (so the listing stays put). They need
  Send Messages in Threads, Attach Files and Read Message History there, to answer in their thread.

## Tests

`npm test` at the repo root runs them (with `npm ci --prefix bot` done once). They use real phone screenshots
(`tests/fixtures`) and a stand-in for Claude, so they cost nothing.
