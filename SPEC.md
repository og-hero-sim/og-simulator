# Overgeared Hero Backpack Simulator — Specification (v5)

Checked against the code on 2026-12-24. How a battle runs, step by step, is in [docs/combat-mechanics.md](docs/combat-mechanics.md); the numbers are in `data/config.yaml`. `tests/data/docs-up-to-date.test.ts` compares the facts in both documents with the code, so a rule change has to update them too.

## 0. How to read this document

- **[UNVERIFIED]** marks a mechanic that is my best current understanding and may be wrong. Anything marked this way must be configurable (a value in `data/config.yaml` or a swappable rule), not hardcoded.
- **[LATER]** marks a feature that is planned but not built yet. Don't build it until I ask. When it's built, take the mark off here.
- Nothing in here is final. The effect and status system in particular will grow, so leave room for new types.
- **Game data lives in `data/`**, one database per category (`data/items.yaml`, `data/gear.yaml` …): the wiki's data with my corrections merged in, and my corrections win. `docs/wiki-data/` is the original wiki transcription, kept as reference. A full scraper (`tools/wiki-scraper/SCRAPER_SPEC.md`) is optional and [LATER].
- Terminology (keep it consistent in code and UI):
  - **Gear** — equipped in the main menu, brought into every battle automatically.
  - **Item** — bought in shops during a run.
  - **Starting equipment** — items that can be brought into a battle: a few defaults per class, the rest unlocked through hero stars. The wiki calls these **supplies**, and the capacity **Supply Ability**.
  - **Item dot** — the marker in a slot near an item showing where that item's effect reaches. The wiki calls these **sockets**.
  - **Item effect** vs **status effect** — two different things (see §5).
  - **Tick** — 0.02 seconds of combat time (0.1 s until 2026-11-06).
  - **Classes** — Warrior, Ranger, **Wizard** (internal ids `warrior`, `ranger`, `wizard`). Note that "Mage" is the name of a Rare Wizard *hero*, not a class.

## 1. Purpose and scope

A simulator for the backpack mechanics of *Overgeared Hero: Merge RPG* (5minlab / Krafton). Items of different shapes are placed on a grid backpack, interact with each other through item dots, and the hero then auto-battles in real time.

### What it does

1. Items, gear, heroes, blessings, pets, skins, auras, artifacts, relics, statuses and my account are all data.
2. Bags are built on a grid in a web app (published on GitHub Pages) and checked as you build.
3. Final stats, and which effect applies where, with a breakdown.
4. Deterministic real-time battles with hero skills, skill links, blessings, gear skills, pets and skins, against a player's build, a chapter stand-in, the raid boss, a typed-in enemy or a target dummy (§7.5).
5. An optimizer that searches for a better layout and item choice for each mode: against saved builds, against the picked enemy, or for damage (§8).
6. Builds shared as short codes, and bags read from a screenshot (§4.8, §8).
7. A Discord bot: chapter monsters from players' screenshots, the suggestions forum, video submissions, the placement and arena puzzles and the build ladder (`bot/README.md`).
8. Placement puzzles: fill a bag from a storage full of items, against Optimize and other players (Discord idea, 2026-12-29).
9. Arena puzzles: draft a build that beats the day's target and the rest of its league, and the best build of every league (the owner and players, 2026-12-29).

### [LATER]

- **Chapter monsters in battle:** the bot fills `data/chapter_monsters.yaml`; the Battle page doesn't use it yet.
- **Endless Tower and Double Up battles:** two-hero builds work, but the modes' monsters aren't entered.
- **Full playthrough / chapter planner:** plan a build for each stage of a chapter within its gold budget.
- **Enemy traits as effects** (only Short Time Limit does something now, §4.9).
- **Special Shop** items in the optimizer (§4.5).
- **Economy effects:** coin gains, rerolls, interest, aura skills, shop-only hero, pet and skin skills (§4.10).

### Non-goals

Graphics recreation, energy/idle/gacha systems, networking, reading game files or memory. **Ownership effects on HP and ATK** (from owning heroes, pets, skins, artifacts and relics) are ignored: they're already in the HP / ATK I type in. Ownership stats other than HP and ATK (auras, relics) do count (§4.3).

## 2. Guiding principles

- **Data-driven.** Items, gear, statuses, enemies, pets, heroes, and blessings are defined in `data/`. Adding a new item should only touch data. A genuinely new kind of behaviour gets a new generic effect type in code, never an item-specific branch.
- **Unverified rules are configurable.**
- **Deterministic.** Same inputs + same RNG seed = same result. All randomness goes through one seeded RNG.
- **Every data entry records where it came from** (`source: manual | wiki | observed`, plus a URL for wiki data, and `verified: true/false`).
- **Wiki data is not trusted blindly.** Where my in-game observations disagree with the wiki, my observations win and the wiki's value stays in the entry's `corrections`.
- **Tested at every layer.** Grid, effect resolution, and combat each have unit tests. Behaviour I've confirmed in-game becomes a regression test (§10).

## 3. Tech stack

The simulator is a web app, published as a **static site on GitHub Pages** at https://og-hero-sim.github.io/og-simulator/ (user, 2026-10-18). It also runs locally (`npm install && npm run dev`, then open localhost). `vite build` bundles `data/` (YAML and images) into the site, and saves (account, builds, item editor edits) live in the browser's storage, with account export / import as the backup (§4.8). `.github/workflows/deploy.yml` tests, builds and publishes on every push to `main`. A first visit gets an empty account and one starter build (`src/ui/starter/example.yaml`).

- TypeScript throughout, so the engine and UI share one codebase.
- Engine: pure TypeScript with no UI dependencies, so it can also run headless (tests, Monte Carlo, later optimizer).
- UI: React + Vite.
- Data: YAML files validated at load time with `zod`; validation errors name the file, entry, and field.
- Tests: Vitest.
- Speed (2026-12-12): Monte Carlo, the optimizer's battles and screenshot reading run on Web Workers (`src/ui/workers`), split so results match one thread exactly. The screenshot reader's pixel comparison also has a Rust/WebAssembly copy (`rust/screenshot`, built with `npm run build:wasm`; the built `.wasm` is committed so the site runs without Rust installed). It must give bit-identical scores to `compare` in `src/engine/screenshot/match.ts` (`tests/real-screenshots.ts`): a change to one is made in both. The battle engine stays TypeScript only.
- A small headless CLI (`npm run sim -- battle layouts/x.yaml --runs 1000`) for batch runs.

```
src/engine/
  bag.ts          # bag mask, shapes, rotation, placement, item-dot resolution
  model/          # zod schemas, one per category, plus config, profile and layout
  loader.ts, loader-*.ts  # the game data read, merged and checked
  accountStats.ts # my stats, calculated from gear, blessings, auras, artifacts and relics
  stats.ts        # stat aggregation per item
  validate.ts     # the build's checks
  saves/          # saved files, migrations, build codes, monster codes
  screenshot/     # reading a bag from a screenshot
  optimize.ts
  optimizer/      # the optimizer's scoring, item roles, bag arranging and moves
  arena/          # arena puzzles: leagues, scores, codes, the best starting equipment
  economy.ts      # what a shop reroll brings in
  placement/      # placement puzzles, their codes and scores, and the learned placement table
  effects/        # effect resolution + one handler per generic effect type
  statuses/       # status effects and modifiers
  combat/         # tick-based battle simulation, battle modes
  workers/        # what the Web Workers run
  rng.ts
src/ui/           # React app; App.tsx puts the pages together
  app/            # what App.tsx uses: state hooks (use*.ts), the Build page's boxes, dialogs, settings
  components/     # the other pages and the parts they share
  state/          # rules without any React
  styles/         # the stylesheet, one file per part, in the order styles.css lists them
  workers/        # starts the Web Workers
src/server/       # saves to files when run locally
src/cli.ts
bot/              # Discord bot: chapter monsters, suggestions, videos, puzzles (own README)
rust/             # the screenshot reader's fast copy
docs/
  combat-mechanics.md  # how a battle runs today
  item-readings.md     # how unclear effect texts are read
  monster-code.md      # the monster code format
  wiki-data/      # game data reference transcribed from the wiki (markdown) + REVIEW.md
tools/
  arena/          # looks for the best build of every arena league
  wiki-dump/      # the quick script that produced docs/wiki-data
  bench/, screenshot-bench/  # speed and screenshot-reader benchmarks
  code-map.ts     # `npm run map`: every file with what it is for, and who uses a function
  privacy-check.mjs, hooks/  # stops private words from being published
  wiki-scraper/   # [LATER, optional] full scraper, own spec (SCRAPER_SPEC.md)
data/
  <category>.yaml # one database per category, complete entries (wiki + my corrections merged)
  # categories: items, gear, heroes, blessings, pets, auras, skins, relics, statuses, enemy_traits, enemies
  chapter_monsters.yaml  # chapter monsters from the Discord bot (not used in battles yet)
  placement_table.yaml, strong_builds.yaml  # made by `npm run train-placement` and `npm run strong-builds`; by hand only strong builds marked by_hand
  real_builds.yaml       # builds people really play, dealt by the placement puzzles; `npm run real-builds` adds new ones
  arena_leagues.yaml, arena_builds.yaml  # the arena puzzles' leagues, and their builds (made by `npm run arena-builds`; by hand only builds marked by)
  training.yaml   # Combat Training tables (loaded, not used)
  stats.yaml      # stat registry
  config.yaml     # tunable rules
  SOURCES.md      # log of everything pulled from the wiki
  images/, assets/  # pictures (wiki, my screenshots, the official fan kit)
profile/profile.yaml  # my account, when run locally (ignored by git)
layouts/          # saved builds, when run locally (ignored by git)
tests/            # engine/, ui/, data/, server/, privacy/, health/ (no dead code), fixtures/
```

Each database entry is complete, like a wiki page: the wiki's data with my in-game corrections already applied (corrections win). Where an entry differs from the wiki, its `corrections` list keeps the wiki's value (`field`, `wiki`, `source`, `verified`), and the Data tab lists them all. `old_ids` keeps ids an entry had before a rename, so old saves still load. New wiki data is added to the databases directly (reported and logged in `data/SOURCES.md`). Until 2026-11-07 the data was split into `wiki/` and `manual/` layers; their comments are kept in `docs/data-history.md`.

## 4. Domain model

### 4.1 Backpack

- Full-size bag: **8 wide × 6 tall**.
- Smaller or irregular bags (before the maximum is unlocked) are a **binary mask**: a flat array where every 8 entries is a new row, `1` = usable slot, `0` = not. A full bag is 48 ones. The width is always 8; the height is `mask.length / 8`.

```yaml
bag:
  mask: [0,1,1,1,1,1,1,0,
         1,1,1,1,1,1,1,1,
         1,1,1,1,1,1,1,1,
         0,1,1,1,1,1,1,0]
```

- Coordinates: `(x, y)`, `(0, 0)` top-left.
- **Bag sizes by class** (user, 2026-10-19): besides the full bag, every class has three smaller bags named by their cell count, `x26`, `x32` and `x38`, in `data/config.yaml` (`bag.sizes`). The Bag box picks one for the build's hero class. There's no cell-by-cell editing any more (user, 2026-12-12); a saved bag with its own cells still loads.
- Items can sit at most **4 cells outside the bag** (they do nothing there); moving or dropping one further stops at that edge, so nothing is lost off the grid.
- **Storage** (user, 2026-10-19): a box beside the bag where items are set aside while rearranging, anywhere (not on a grid). Stored items don't fight or count towards the build's value; they're saved with the build (`storage`, positions as shares of the box).

### 4.2 Shapes, rotation, item dots

- Every item has a **shape**: a list of cells relative to its origin.
- **Every item is rotatable** in 90° steps. Symmetric shapes simply look the same after rotation.
- Items that interact with other items have **item dots**: a list of cells relative to the item's origin. The wiki gives one set of sockets per item; by default, every dot-based effect on that item uses that set.
- **Item dots rotate with the item.** Shape cells and dot cells go through the same rotation transform, so a dot to the right of a sword is below it after a 90° clockwise rotation. Test this for all four rotations, using an asymmetric shape with asymmetric dots.
- An item dot "touches" whatever item occupies that cell.
- **If one target item is covered by more than one of the source item's dots, it counts once** for that effect.
- **Item dots that land outside the bag or on a `0` cell touch nothing and do nothing.** No wrap-around, no errors, no null references. This needs explicit tests at every edge and corner, and with irregular masks.
- There is no general concept of adjacency for effects — only item dots decide what an effect reaches.
- **An item's dots can never land on the item's own cells** (in any rotation). This is a hard data error: the loader must reject such an item with a loud, clear error naming the item and the offending cells, and the engine must assert it never happens at runtime. Add tests for this.
- **Items without a shape** (e.g. a new item before its dimensions are entered) can't be placed. The UI lists them as "needs shape" with a shortcut to the item editor (§8.2).

### 4.3 Account stats and stat stacking

- **HP, ATK and Initial Block** are typed in, exactly as the in-game *Stat Details* screen shows them (user, 2026-12-12: always typed in; the "Calculate" mode is gone). Gear, blessings and ownership are already in those numbers, so nothing is added to them.
- **Every other stat is calculated** (user, 2026-10-16): equipped gear's stat lines up to its rarity, the weapon's bonus stat (by rarity and tier, the same for every weapon: `gear.bonus_stat_known`), the hero's blessings, owned auras, the weapon's artifact and owned relics.
  - **Basic stats (raw numbers):** `HP`, `ATK`, `Initial Block`. The game shows them abbreviated (e.g. `4M`, `1.34M`), so inputs must accept `K`/`M`/`B` suffixes.
  - **Detailed stats (global):**

    | Stat | Unit | Notes |
    |---|---|---|
    | Crit Rate | % | no cap (user, 2026-10-22): at 100% or more every hit crits once, and what scales with Crit Rate keeps growing |
    | Crit DMG | % | default 100% (crits deal 200%) |
    | Item Haste | % | |
    | Accuracy Bonus | % | |
    | Evasion | % | reduces enemy weapon accuracy; Dodge stacks add to it (§5.3) |
    | All DMG Increase | % | |
    | Attack DMG Increase | % | weapon damage |
    | Burn / Poison / Spike DMG Increase | % | status damage, one stat each |
    | [Creature] DMG Increase | % | damage from items tagged as creatures |
    | Burn / Freeze / Poison Inflict Increase | % | more stacks applied, one stat each |
    | Final DMG dealt to Bosses Increase | % | separate final multiplier, only vs. bosses (§7.3) |
    | Final DMG dealt in PvP Increase | % | separate final multiplier, only vs. players (§7.3) |
    | Bonus Coins | flat | economy [LATER] |
    | Free Reroll Per Round | flat | economy [LATER] |
    | Extra Coin Per Round | flat | economy [LATER] |
    | Interest Per 5 Coins Per Round | flat | economy [LATER] |

  - **More stats will appear** as new items unlock them (e.g. Healing Power Enhance, Block Gain, Vamp Recovery Amount, DMG against Stunned enemies from blessings). Define all stats in a registry (`data/stats.yaml`: id, display name, unit, group, cap, default) so a new stat only needs a registry entry. 
  - Two identical rings or gloves count as two pieces.
- **HP, ATK and Initial Block don't change as inputs during a battle.** "Total ATK +x%" gained in battle multiplies damage on top. Meow Mage's Meow! carries its bonus ATK over between fights, so the Battle page has a box for what it already gained (`carried_atk`; user, 2026-12-12).
- **Max HP gains** during battle (e.g. Golden Pig, Lithinum) raise current HP by the same amount, so a hero at full HP stays at full HP.
- **Block** works like a second HP bar on top of health:
  - The basic stat **Initial Block** sets how much block you start the battle with.
  - During battle, items add block and some items remove the enemy's block. This changes the current block amount, not the basic stat.
  - Incoming damage depletes block first, then health.
  - Model block as a tracked resource on each combatant so effects can read and change it.

#### Scaling item values with basic stats

- Item values scale linearly with basic stats. Every scaled value is stored as a **ratio** of a basic stat:
  - **Damage** values scale with **ATK**.
  - **Block removal** (e.g. Spear's "Removes 1.2x Block") scales with **ATK**.
  - **Heals, HP boosts, and block gains** scale with **HP** by default (the wiki writes "0.10x Max HP").
  - The wiki writes ratios with a stat word attached (`1.5x ATK DMG`, `0.20x Block`, `0.10x Max HP`). The scraper maps known phrasings to a basic stat and flags any it can't map as `scales_with: unknown`.
- At simulation time: `value = ratio × current basic stat` from the profile. Changing stats in the profile rescales every item.
- A ratio can come from two places:
  1. **The wiki** (via the scraper): an exact ratio like `1.5`.
  2. **My in-game observations**: the in-game number shown on the item plus my relevant basic stat at the time. I only ever see values *after* scaling, so observations are how I check wiki data.

  ```yaml
  stats:
    damage:
      scales_with: atk
      ratio: 1.5                       # from the wiki
      observations:                    # optional, strings exactly as shown in-game
        - { shown: "2.01M", stat: "1.34M" }
  ```

- **Precision of observations:** displayed numbers are rounded, so each observation is really a range.
  - Store values **exactly as typed** (e.g. `"1.34M"`, `"812.5K"`). The number of digits shown tells the engine the precision. Below 1M the game shows an extra decimal place, so those observations are more precise.
  - The game **rounds** displayed numbers, so `1.34M` means 1.335M–1.345M. (Keep truncation as a config option just in case.)
  - Each observation gives a **ratio range**. Multiple observations are **intersected**; the simulator uses the midpoint.
  - If there's a wiki ratio, check that it falls inside the observation range and warn if not. That's how wrong wiki data gets caught.
  - If observation ranges don't overlap, show a clear error (typo, or the item doesn't scale as assumed).
  - The GUI shows each item's ratio, its range, and the relative uncertainty (± %).
  - Unit tests cover range parsing for `K`/`M`/`B` with different decimal counts, both rounding modes, and intersection.
- **Percentage stats** (haste, crit, accuracy, etc.) are not scaled.
- **Percentage bonuses stack additively, never multiplicatively.** Bonuses can be global (from Stat Details) or item-specific (from another item's effect). An item's final value is its own base + global bonuses + bonuses it receives.
  - Example: a leather glove gives 15% haste to items under its dots. Two gloves on one item = 30%, not 1.15². With 10% global haste, an item under one glove has 25% haste; items not under a glove have 10%.
- Store final stats **per item**, not just per hero, and keep the breakdown (where each bonus came from) for the UI.

### 4.4 Rarities (the wiki calls them grades)

- Items: Common → Uncommon → Rare → Epic → Legendary.
- Gear, blessings, and pets: up to Mythic (gear Common → Mythic; pets Rare → Mythic).
- Heroes: Rare, Epic, Legendary.
- Keep the rarity lists in config.

### 4.5 Items, gear, and starting equipment

**Common item fields** (all kinds):

| Field | Notes |
|---|---|
| `id`, `name` | |
| `rarity` | |
| `shape` | relative cells; may be missing for gear until I enter it |
| `dots` | relative cells (sockets) |
| `tags` | every item has tags; effects can filter by tag. "Weapon" always means the `weapon` tag. |
| `class_restriction` | list of classes that can use it (e.g. bows: `[ranger]`). Empty = any class. Must be shown clearly in the UI. |
| `hero_exclusive` | optional hero id; shown clearly in the UI with the hero's name |
| `skin_exclusive` | optional skin id: only that skin's skill makes the item (Mr. Chubby Snowman). Placed by hand, never picked by Optimize |
| `stats` | e.g. `damage` (ratio of ATK), `cooldown` (seconds), and where relevant `accuracy`, `crit_chance` (default 0%), `crit_damage` (default +100%), `hits` (default 1) |
| `effects` | list of item effects (§5.2) |
| `source`, `verified` | provenance (§2) |

**Items (shop items)**

- Rarity Common to Legendary, **no tiers**.
- `value`: shop price in gold. If the wiki shows `?`, use `0`.
- **Sell value = `ceil(value / 2)`.** Computed, never taken from the wiki.
- `merges_into` / `components`: merge recipes. Recipes may differ by class. `used_up_by` marks an item that merging keeps, except in the listed recipes (Anvil: only Massive Hammer uses it up; user, 2026-12-24). Data only — merging is not simulated; I place whatever result item I want directly.
- `special_shop: true` marks items only obtainable from the rare Special Shop. The optimizer never offers them; no item is marked yet.

**Items without a cooldown (spells, tools, armor)**

- Only items with a `cooldown` attack or activate on their own timer.
- **Spells** (tag `spell`) mostly have no cooldown. They activate only when another item activates them through its dots, e.g. a staff's "On Attack: Activate [dot] Spell", Wyrd Branch's "3s after Start of Battle: Activates [dot] Spell", or Wizard's Hat's "On [dot] Spell Activation: 20% chance to activate again". Model this as an `activate_item` action targeting items under the dots, which fires the target's `on_activation` effects and attack. Confirmed in-game.
- **Some spells also have a cooldown** (e.g. Thunder Dragon is a Creature and a Spell with a 2.5 s cooldown). Those attack on their own timer like any weapon, and can also be activated by other items. An external activation is independent: it doesn't reset or change their cooldown.
- Other items without a cooldown act only through their effect triggers (start of battle, every N s, on hit, etc.).

**Pet-spawned items**

- Some pets put items into the bag (e.g. Venomous Spider Egg Sacks). The wiki lists them on the Items page under a "Pet" tab.
- Treat them as normal items with `kind: pet_spawn` and `value: 0`.
- While the pet (or skin skill) that spawns them is on, they're real items in the bag, drawn as **shadows** (faded, dashed, no copy numbers; user, 2026-12-14). They go in **biggest shape first**, each in the first spot it fits, scanning left to right, top to bottom, unrotated. I can move them.
- Any other item can be put over a spawn: the spawn moves to the first free spot, or to the storage box if there's no room. A spawn can't go on top of another item.
- The **Pet spawns** tick box under the bag (mine and, since 2027-01-02, the opponent's: a Discord suggestion) keeps them out of the bag; the battle then drops them in the first free spots at the start.
- The shop's item list never lists them.
- Items marked "Disappears after battle" are removed at the end of each fight (`temporary: true`).
- Some spawned items change during the battle (e.g. an egg hatches into a bug after a few seconds). Model this as an item effect that replaces the item in place.

**Gear**

- Equipped in the main menu and brought into every battle automatically.
- **Slots:** 1 Weapon, 1 Shield, 2 Rings, 2 Gloves. The profile and GUI enforce these limits.
- **Gear takes up bag slots just like regular items**: it has a shape, is placed on the grid, and can rotate.
- The wiki doesn't list gear shapes or dots, so they were entered from in-game sprites. Every piece has a shape now.
- Has `level`, `rarity` (Common to Mythic), and `tier` (e.g. "Legendary+3"). Tiers: Epic +0 to +2, Legendary +0 to +3, Mythic +0 to +4 (`gear.max_tier`).
- **Effects by rarity:** each gear piece has a base effect plus one extra effect per rarity, listed separately for each gear item. The effect for a rarity applies when the gear is at that rarity or higher.
- **S-rank gear** is a special flag, generally stronger, and only obtainable from certain chests. It starts at epic (`gear.s_rank_min_rarity`).
- **Gear weapons** have:
  - a **basic attack**. Its stats (DMG, cooldown, accuracy, crit rate) aren't on the wiki, so they come from the game. Some basic attacks hit more than once (e.g. "Attack 2 times").
  - a **skill**: its own damage and trigger — a fixed timer ("Activates every 8 seconds"), a charge gauge ("Activates whenever Skill Gauge reaches 100%"), or both. Meteor Hammer's skill, which activates in Berserk, isn't simulated yet [LATER].
  - a **bonus stat** (e.g. All DMG +12.5% at epic +0) that grows with rarity and tier and is the same size for every weapon (user, 2026-12-13). It's part of the calculated stats (§4.3). A known value is only shown, not typed (Discord suggestion, 2027-01-02). Common, uncommon and rare values aren't known: they have to be typed in, with a red warning until then.
  - **Freeze does not slow gear weapon skills** (§5.3). Haste doesn't affect them either.
- **Shields, rings, gloves** have a gear effect and rarity effects, no attack. Haste shortens their "Every Ns" effects like a cooldown (owner, 2026-12-26); it doesn't touch pet, weapon and hero skills.
- Gear effects can introduce **named, gear-specific mechanics** (e.g. Everfrozen's *Frostbite*, Divine Smite's *Divine Protection*, Omnicleaver's *Charge*). Define these as custom statuses in data, using the same stacking-status system, with their rules written out. If a mechanic doesn't fit, add it as a new generic effect type.

**Artifacts and relics** (user, 2026-12-12; reference in `docs/wiki-data/artifacts.md`)

- An **artifact** is exclusive to one weapon (gear `artifact` in `data/gear.yaml`; gear artifacts aren't released yet). Once owned it's **always on**: it can't be taken off, only its stars (0–10) are picked, or **"-" = not owned** (user, 2026-12-13): no main stat, no special ability. A new account owns none; accounts saved before version 11 keep every artifact at 0★ as they played before. Stars are **account-wide** (Profile tab, Artifacts & Relics; also shown beside the weapon's bonus stat in the Gear box).
- **Main stat** (All DMG or All DMG Reduction): 25% at 0★, +3% per star, 55% at 10★, the same for every artifact (`config.gear.artifact`). It counts in my stats while its weapon is equipped.
- **Special Ability**: effects added to the weapon and **mods** that change a number in the weapon's own effects or skill (`add` / `set` at a dotted path), each from a star level (0★ and a 4★ upgrade so far). Generic: no artifact is named in engine code. A mod that matches nothing is a load error. Numbers not from the game carry an `assumption` and warn in battle (Shattered Skyshard's 10 meteors a second).
- **Relics** (our name; the game has none, `data/relics.yaml`): owned relics add one stat to every build, 1% at 0★ + 1% per star up to 10★ (`config.relics`).
- **Ownership Total ATK / HP lines of both are ignored** (typed-in ATK / HP already have them).

**Starting equipment (supplies)**

- Each hero unlocks specific supply items at certain star levels. Those are listed on each hero's wiki page (§4.6).
- **Default starting equipment** needs no hero unlock: every hero of the item's class can bring it, or every hero for a class-free item. Marked `default_supply` in `data/items.yaml`, from my in-game screens (user, 2026-12-24): Buckler, HP Potion, Friendly Dog, Leather Armor (any class); Training Sword, Smithing Stone (Warrior); Training Bow, Monocle (Ranger); Training Staff, Beginner Magic: Energy Bolt (Wizard). Every item costing 4 or more has to be earned (user, 2026-12-24).
- **Supply Ability** (capacity) = **base by hero rarity + 1 per star**. Base: **Rare 5, Epic 8, Legendary 10**. Stars go from 0 to 9, so a 9-star Legendary has 19.
- Cost per item by rarity: Common 2, Uncommon 3, Rare 4, Epic 6, Legendary 8 (in config). 2, 3 and 4 match my in-game screens (user, 2026-12-24); 6 and 8 are [UNVERIFIED].
- **Capacity is a point budget:** the total cost of chosen starting equipment must be ≤ the hero's Supply Ability.
- **Only heroes of the matching class can take a class item as starting equipment.** An item without a class can be taken by every class, whichever hero's stars unlocked it: a Ranger can bring the Golden Pig that Fighter, a Warrior, unlocks (user's screens, 2026-12-24; the wiki says same class only).
- **Hero-exclusive items:**
  - Can be taken as starting equipment by **any hero of the same class**.
  - Cannot be used in merges.
  - Cannot appear in shops unless you're playing the correct hero.
- The simulator checks that the starting equipment chosen fits the hero's capacity and class, and shows a clear error if not.

### 4.6 Classes and heroes

- Three classes: **Warrior, Ranger, Wizard**. 23 playable heroes (listed in `docs/wiki-data/heroes.md`).
- Each hero has:
  - `class`, `rarity` (Rare, Epic, Legendary)
  - `stars`: **0–9**, entered in the profile.
  - **Supply unlocks** by star level:
    - Rare: one item each at stars 1, 3, 5, 7.
    - Epic: one at 0 stars, then one each at 1, 3, 5, 7.
    - Legendary: two at 0 stars, then one each at 1, 3, 5, 7.
  - **Hero-exclusive items** and their recipes (from the hero's page).
  - **Two skills**, simulated for every hero (skills that only matter in the shop do nothing in battle).
  - **Skill Links** (simulated): a hero's own link slot 1 unlocks at 4 stars and slot 2 at 8 stars. A slot holds a skill from another hero in the same class. That hero shares one skill at 4 stars and the other at 8 stars; which skill comes at which star is listed per hero (e.g. Rose: Parting Rose at 4, Impale at 8).
  - **Skins** (built 2026-10-17): skin skills have quests and star levels (0–5) and say who can use them (all heroes, a class, a hero). Data in `data/skins.yaml`. **The skins I own and their stars are account-wide** (user, 2026-10-19); **each build brings up to 2 skin skills and says whether their quest is done**. A skill works only for heroes it's available to, if owned, once its quest is done; star rows add to the 0★ reward.
  - **Enhanced slots** (Venom's Poison Coating, Cecilia's Instant Casting): random in game, so they're marked on the bag by hand. Each skill says in its data how many slots it enhances, their colour (Instant Casting green, Poison Coating purple; user, 2026-10-19) and what it does there; the Bag box only offers the build's hero's own (or linked) skill. Venom's Poison Coating blessing adds its value in slots.
  - **Ownership effect** (HP / ATK): ignored, it's already in the typed-in numbers.
- **Blessings** (Dragon's Blessing) are **per hero and account-wide** (user, 2026-10-19: "you get one per hero in game"; saved in the account, edited in the Profile tab or from the Build tab's Hero box, the same in every build with that hero):
  - Each hero has their own set of **up to 5 blessings**. (The wiki ties the slot count to Dragon's Blessing level; I just enter the blessings I have, so the simulator always offers 5 slots and doesn't ask for a level: user, 2026-10-20.)
  - **At most one of each unique blessing** per hero, at any rarity. Common and class blessings can be taken several times (user, 2026-11-24: e.g. two Item Haste).
  - **Common blessings**: any hero. Each has a value range per rarity, Common to Mythic (e.g. All DMG: Common 1–2%, Mythic 15–20%). Some start at Uncommon.
  - **Class blessings**: tag-based (e.g. `[Sword] DMG`), Rare to Mythic, one value range for all of them. Only on heroes of that class.
  - **Unique blessings**: only on their own hero. Every hero has them except Fighter, Archer, and Mage. They have a **fixed value per rarity** (not a range), mostly Epic to Mythic. Many buff a hero skill; the rest are plain stat bonuses. All of them are simulated.
  - **Linking a skill does not unlock its blessing.** A unique blessing that buffs a skill only applies to its own hero, even if another hero links that skill.
  - I enter the **exact value** of each blessing I own. The GUI shows the valid range for its rarity and warns (doesn't block) if the value is outside it. Picking a rarity fills in the middle of its range, and typing a value picks the rarity it belongs to (Discord suggestion, 2027-01-02); the number two rarities share keeps the rarity it had, else it's the higher one. A slider beside the number goes over what the picked rarity can be (Discord suggestion, 2027-01-02).
- **Double-up builds** (user, 2026-12-12): some event modes play **two heroes at once** (their alternating shops are ignored). A build can name a second hero (`partner_hero`; picked as the second hero in Endless Tower, Double Up and Testing; the other modes play one hero). Items of **both heroes' classes** are allowed; **both heroes' Dragon's Blessings add up**; **both heroes' own skills and skill links** run in battle (a skill both have counts once). Each hero's skill links still follow the rule above: only skills of heroes of that hero's own class. In a double-up build **each hero has one link slot**: the first hero picked at 4★, the second at 8★ (it holds the hero's first link). **Supply Ability is the average of the two heroes', rounded up** [UNVERIFIED] (official notes 1.42.0; the owner can't test it, so the build warns about it); starting equipment unlocked for **either class** can be brought; pets still have **5 points**; either hero's exclusive items can be in the shop. The two heroes have **different classes** (`dual_hero.same_class`; Discord suggestion, 2026-12-30): the second picker greys out the first hero's class, and a build with two of the same class gets an error. An icon swaps the two heroes. **Each hero wears one skin** (instead of 2 in all), one that fits them as usual; its skill then works for the build. Bag sizes are chosen as usual (both classes' x26 / x32 / x38 are offered). All of it is in `data/config.yaml` (`dual_hero`).

### 4.7 Pets

- Up to **3 pets** equipped at once.
- Each pet has an **active skill** with an **activation cost** of 1–3 points. Each hero has **5 points** per run, so the GUI warns if the active pets cost more than 5.
- Stars: **0–6**. Extra effects unlock at certain stars (listed per pet; e.g. 1, 2, 4, 5 stars), and some reduce the activation cost.
- **The pets I own and their stars are account-wide** (user, 2026-10-19); a build picks up to 3 of them and which are active.
- Pet levels only raise HP/ATK, which are already in Stat Details, so they're ignored.
- Many pet skills only affect the shop or merging (e.g. Geezer's Special Shop, Mimic's auto-merge). Those are [LATER] economy effects; only the arena's realism score uses Mimic and Geezer.
- Every pet that acts in battle or puts items in the bag is simulated, with its effects per star level in `data/pets.yaml`. They use the same generic effects as items: **no pet-specific code in the engine**.
- There's one of each pet. A pet can be switched on or off from its picture.
- **Big spiders add up** (owner, 2026-12-24): the Hefty Egg Sack's Large Venomous Spider lasts across chapters and stays hatched. In the pet's box I pick how many are **already hatched** from earlier rounds; they start the fight hatched, and this round's sack comes on top. With the pet switched off they stay (with its star bonuses) and there's no sack. A pet is used once per round, so there's a **warning, never a block**, above the round number or above 8 (`pets.lasting_spawns` in `data/config.yaml`). The round number is the one picked on the Battle page (owner, 2026-12-25); outside chapters only the 8 count. In data it's `stays_as` on a pet's spawn.

### 4.8 Player profile

`profile/profile.yaml` holds my account. This is the original **version 1** file, kept here because old files still have to load; what each later version changed is listed below it:

```yaml
basic_stats: { hp: "4M", atk: "1.34M", initial_block: "1.43M" }   # Stat Details screen
detailed_stats:                                  # keys come from data/stats.yaml
  crit_rate: 50
  crit_dmg: 100
  item_haste: 14
  evasion: 15
  all_dmg_increase: 6
  burn_dmg_increase: 56
  burn_inflict_increase: 50
  bonus_coins: 10
  final_dmg_pvp_increase: 10
heroes:                                          # all heroes I own
  - id: rose
    stars: 6
    links: [parting_rose]                        # chosen skill links
    skin: null
    blessings:                                   # per hero
      level: 5                                   # Dragon's Blessing level → slots
      equipped:
        - { id: all_dmg, rarity: epic, value: 7.4 }
        - { id: rose_spike_dmg, rarity: legendary, value: 25 }
active_hero: rose
gear:
  weapon:  { id: thunderbolt_spike, rarity: legendary, tier: 3, level: 40 }
  shield:  { id: wooden_shield, rarity: epic, tier: 0, level: 40 }
  rings:   []
  gloves:  []
pets:
  - { id: venomous_spider, stars: 3, active: true }
aura: aura_of_vitality
```

Everything saved is editable from the GUI (§8.1).

**The current saved-file version is 14** (`SAVE_VERSION` in `src/engine/saves/files.ts`).

**Version 2 (user, 2026-10-18).** Since version 2 the account and the builds are split:

- **Account** (`profile/profile.yaml`, Profile tab): only what's the same for every build — the heroes I own with their **stars and skill links**, and my **auras**. Saved automatically.
- **Build** (`layouts/<name>.yaml`): the hero, its **blessings**, **gear**, **pets** (with stars), up to 2 **skins** (with stars and quest done), **HP / ATK / Block**, the bag and the battle settings.
- **Hard rule: a file saved by any version must load in every later version.** Every file has a `version`; older versions migrate step by step (`src/engine/saves/migrate.ts`); anything that still doesn't fit is dropped with a note and the rest loads; unknown ids are kept and reported by the checks. Frozen fixtures of every released version live in `tests/fixtures/saves/<version>/` and must keep loading. A version-1 account keeps the whole old profile under `migrated_from_v1`, so version-1 builds are completed from it exactly as version 1 did.
- **Version 9** (2026-12-12): a build can name a second hero (`partner_hero`) for double-up builds; build codes of version 9 carry it. Left out = one hero, so older files and codes load unchanged. Fixtures: `tests/fixtures/saves/v9/`.
- **Version 10** (2026-12-12): item shape corrections (`RESHAPED_ITEMS_V10` in `src/engine/saves/migrate.ts`: Staff of the Sage, Harpoon and Golden Harpoon are 4 cells long, not 3). A placed copy keeps the cells it had and grows at the end away from its dots, whatever its rotation (user, 2026-12-12); if the new cell is outside the bag, closed or taken, the item goes to the storage box with a note. Fixtures: `tests/fixtures/saves/v10/`, `tests/fixtures/saves/v9/edge/sage staff.yaml`.
- **Version 11** (2026-12-13): an artifact can be not owned ("-"). Accounts saved before it keep every artifact at 0★, as they played before. Fixtures: `tests/fixtures/saves/v11/`.
- **Version 12** (2026-12-24): a build's pet can have lasting spawns from earlier rounds (`kept`: Large Venomous Spiders, §4.7); build codes of version 12 carry it. Left out = none, so older files and codes load unchanged. Fixtures: `tests/fixtures/saves/v12/`.
- **Version 13** (2026-12-28): a build can say which game mode it was made for (`game_mode`); it only sorts the build list, and build codes leave it out. Left out = any mode, so older files load unchanged. Fixtures: `tests/fixtures/saves/v13/`.
- **Version 14** (2026-12-28): Violet Assassin takes up 3x2, not a T (`RESHAPED_ITEMS_V14`). A placed copy keeps the T's stem and fills the column on one side of it, or on the other side if that one is blocked; if neither is free, it goes to the storage box with a note. Fixtures: `tests/fixtures/saves/v14/`, `tests/fixtures/saves/v13/edge/violet assassin.yaml`.
- **Account export / import**: one `.zip` with `profile.yaml` and `builds/*.yaml` (the full backup; kept, user 2026-11-24).
- **Build codes** (user, 2026-11-24) replace build files: Export shows a build as one line of text (format letter + base-85 bit stream with a check value; 85 keyboard characters, none that Discord formats: no asterisk, underscore, tilde, backtick, pipe, `>`, backslash, `:` or `@`, and no spaces). By default it holds the build (name, hero, bag, items, storage, enhanced cells), gear, pets and skins; the battle settings and the full profile are options. Import takes a pasted code (into the temp build; parts not in the code keep what's open; a code with a profile can replace mine if I tick it); the Arena opponent can be a code too (with its own profile if it has one). Ids and field names are numbers in an append-only table (`src/engine/saves/codeTable.ts`, `npm run code-table`); a code records its save version and opens through the same migrations as saved files. Frozen codes: `tests/fixtures/codes/A/`.

**Version 3 (user, 2026-10-19): everything I own is account-wide again.**

- **Account**: HP / ATK / Block as Stat Details shows them (`stats`; left out until entered), the heroes I own with their stars, skill links and **Dragon's Blessings**, the **pets** and **skins** I own with their stars, and auras.
- **Build**: the hero, gear (rarity and tier), which pets it brings (and which are active), up to 2 skins (and their quests), the bag, the storage and the battle settings.
- Migration: a version-2 account that came from version 1 takes these from the old profile kept inside it. A version-2 build keeps its own blessings, stars and HP / ATK / Block (under `legacy` when read, and they win so it plays as it did) until the app opens it: then they move into the account where the account has none yet, and where it already has other values the account's are used and a note says what the build had. Fixtures: `tests/fixtures/saves/v3/`.
- **Version 4** (2026-10-20): only new optional settings (the battle's chapter; typed-in attacks' on-hit statuses and % of max HP), so version 3 files move up unchanged. Fixtures: `tests/fixtures/saves/v4/`.
- **Version 5** (2026-10-20): a build's skin can have its skill **forced on** (`quest_forced`): it works even if the bag doesn't meet its quest now (met earlier in the run, e.g. Dream Eater's creatures sold since), and the optimizer neither guards nor mentions that quest.
- **Version 6** (2026-10-20): a typed-in attack's on-hit status can be **gained by the attacker** (`self`: Spike, Dodge …) instead of inflicted on me.
- **Version 7** (2026-11-06): the account could hold Combat Training and calculate HP / ATK / Block from it. That mode was removed again (user, 2026-12-12); such files still load with their typed-in values.
- **Version 8** (2026-11-06): Feline Mage is called Meow Mage in game, so its ids were renamed.
- **Combat power (CP)**: not shown; no formula is known (the wiki only says opponents' CP is shown in the Arena, 2026-10-20).
- **HP / ATK / Block are always typed in.** Calculating them needs numbers nobody has (stats per gear level, pet levels).

### 4.9 Enemies

- **Typed-in enemy**: HP, ATK, Block, damage reduction, attacks (damage, % of my max HP, cooldown, accuracy, hits, crit, statuses on hit), a `boss` flag (set by itself for the end of a line and Boss Rush), starting statuses, and resistances/immunities/vulnerabilities (§5.3).
- **Full build**: an enemy can have a whole build (hero, gear, pets, skins, blessings, bag), which works exactly like mine. It counts as a player (PvP) when it has player items, else as a monster.
- **Monster items**: made in the Item editor or the Monster builder (Developer). **Junk** is the filler item that does nothing but can be Sealed. A monster can be shared as a code (`docs/monster-code.md`).
- **Enemy traits**: the wiki's 70 traits are in `data/enemy_traits.yaml` as descriptions. Only **Short Time Limit** (no Berserk) does something. Turning the others into effects is [LATER], one at a time.

### 4.10 Auras

- The stars of the auras I own are in the account. Each aura's **ownership stat counts in every build**, equipped or not (user, 2026-10-16). The Battle page only shows the ones whose stat matters in that fight.
- The equipped aura's **aura skill** is an economy effect (e.g. "Start of Game: Gain 1 Coin"): [LATER].

## 5. Effects

### 5.1 Item effects vs status effects

These are **two different systems with similar names**. Keep them separate in code and in the UI.

- **Item effects** belong to items and gear. They modify stats, deal damage, or **apply status effects** to the player or the enemy.
- **Status effects** live on a combatant (player or enemy) and do things over the course of the battle.

### 5.2 Item effect structure

| Part | Description |
|---|---|
| `trigger` | `passive`, `battle_start`, `on_hit` (this weapon hits), `on_weapon_hit` (any weapon hits), `on_skill_hit`, `on_use`, `on_damage_dealt`, `on_attacked`, `on_dodge`, `on_crit`, `on_status_applied`, `on_block_gained`, `hp_below`, `timer`, … Usually written in-game as "when [item dot] item does X, do Y". |
| `uses_dots` | whether the effect reaches items under the item's dots |
| `filter` | optional tag / rarity / class filter on the items under the dots |
| `chance` | optional probability, e.g. 45% chance to stun |
| `condition` | optional, e.g. "if enemy has ≥ 5 burn", "while Block is active" |
| `limit` | optional, e.g. "once per battle" |
| `action` | `add_stat_pct`, `deal_damage`, `gain_block`, `remove_block`, `heal`, `lose_hp`, `apply_status`, `remove_status`, `cleanse`, `steal_status`, `refund_cooldown`, `charge_skill`, `spawn_item`, `transform_item`, … |
| `target` | `items_under_dots`, `self_item`, `player`, `enemy` |
| `duration` | optional; for time-limited stat changes or statuses |

Every item's and gear piece's text is converted to this structure (`effects_status: complete`). `docs/item-readings.md` lists how unclear texts were read. Leave room for new triggers and actions — this list will grow.

**Multi-hit attacks** (e.g. Thunderbolt Spike's skill: 0.70x ATK per hit, 3 times): the listed damage applies to each hit, and each hit is its own hit event (accuracy, crit, on-hit triggers, Burn and Spike). The hits go out of the hit queue, 0.02 s apart (§7.1).

### 5.3 Status effects

The wiki's *Stats and Effects* page is the main source for status rules. Where it conflicts with my own observations, my observations win (see notes below). All statuses are defined in `data/statuses.yaml` (per-stack values, trigger, chance, interval, caps/floors).

**General rules**

- Stacking statuses multiply their effect by their number of stacks.
- **A chance (e.g. 50%) is rolled once for all stacks together.** If it succeeds, the full stacked amount applies.
- Each status is a **buff** or a **debuff**. Either combatant can hold either kind.
- **Statuses last the whole battle by default.** Some items and gear apply time-limited stacks; track those stacks with their own expiry time.
- **Timed statuses (Poison, Regen) run on a global 2 s timer counting from battle start**, not from when they were applied.

**Buffs**

| Status | Effect per stack | Ratio | Notes |
|---|---|---|---|
| **Focus** | +1% accuracy on all the holder's items. | — | |
| **Dodge** | +1% Evasion: −1% accuracy on each of the opponent's weapons. Enemy accuracy can't drop below 25%. | — | |
| **Swift** | Items activate 1% faster (+1% haste). | — | |
| **Vamp** | On the holder's weapon hit, 50% chance to heal. | **1/200 HP** | Wiki says 0.01x HP — wrong, like its Burn/Poison/Spike numbers. Observed 20.0K at 4M HP. |
| **Regen** | Every 2 s, heal. | **1/200 HP** | Wiki says 0.01x HP — wrong. Observed 6 stacks healing 7.24M on a 241.6M HP enemy. |
| **Spike** | When the holder is hit by a weapon, 50% chance to deal damage to the attacker. | **1/10 ATK** | Wiki says 0.01x — a typo; observed 61.1K at 610.9K ATK. |
| **Waterdrop Cushion** | While below full HP, uses up stacks to heal back up; heal effectiveness scales each stack, and at −100% or worse it heals nothing (user, 2026-12-14). | **1% of max HP** | Refills after damage lands, so one hit bigger than my HP still kills. |
| **Bleed** | HP lost 3 s later instead of now (Holy Night Wolf Darkan; user, 2026-12-24). Every attempted heal removes a multiple of its whole amount, even the part that is wasted (`heal_clears_delayed`). | **1% of max HP** | Block and reductions count when the hit lands. Not cleansable (assumed). |
| **Evade** | Every weapon attack against the holder misses. | — | Never status damage. Has a duration. |
| **Invincible** | Take no damage; ignore all enemy attacks. | — | Usually has a duration. |

**Debuffs**

| Status | Effect per stack | Ratio | Notes |
|---|---|---|---|
| **Burn** | When the holder is hit by a weapon, 50% chance to take damage. | **1/10 ATK** of the inflicter | Wiki says 0.01x — a typo. |
| **Poison** | Every 2 s, take damage. | **1/10 ATK** of the inflicter | Wiki says 0.01x — a typo. |
| **Freeze** | Items activate 1% slower: a final cooldown multiplier (§7.3). No cap. Items only, not gear weapon skills. | — | |
| **Stun** | The holder's item cooldowns don't progress for the duration. | — | Non-stacking, has a duration. |
| **Seal** | A specific weapon or item is disabled for the duration. | — | Targets one item, not the whole combatant. A Sealed weapon's skill doesn't charge until the Seal ends; one already under way still goes off (`seal_gear_skill`). |
| **Heal Amount Reduction** | Reduces healing from items, Vamp, and Regen by the listed %. | — | Healing-increase bonuses counter it additively: `heal × (1 + heal_bonus% − reduction%)`, floor 0. |

- Damage from Spike, Burn, and Poison is status damage: it gets that status's DMG Increase stat and can crit using the status-specific crit bonuses (§7.3).
- "Inflict Increase" stats (e.g. Burn Inflict Increase 50%) multiply the number of stacks applied.
- **Fractional stacks alternate** so they average out: 1.5 stacks per application gives 2, then 1, then 2, then 1 (rounding up first; user). Implement it as a carried remainder per source item and status: each application adds the exact amount to a running total and applies `ceil(total) − already_applied` stacks. Deterministic, no randomness. Test it with 1.5, 1.25, and 0.5.

**Resistances, immunities, vulnerabilities**

| Kind | Examples | Effect |
|---|---|---|
| Resistance | All Debuff Resist; Burn / Poison / Freeze Resistance | Comes off the attacker's Inflict Increase: `stacks × (1 + inflict% − resist%)`, floor 0 (measured, 2027-01-01). All Debuff Resist covers Burn, Poison, and Freeze. |
| Stun Resistance | | Reduces the chance to be stunned. Below 0 (Guard's Gloves) it's added to the Stun Rate, and both raise a stun's own chance: chance × (1 + Stun Rate + what's below 0) (a player's in-game cards, 2026-12-30). |
| Immunity | Burn / Poison / Freeze / Stun Immunity | That status can't be applied. |
| Damage-to-1 | Weapon Attack Immunity, Spike Immunity | That damage type is reduced to exactly 1 per hit. |
| Vulnerability | Attack DMG, Burn, Poison, Spike, Critical Hit Vulnerability | Increases damage taken from that source. Critical Hit Vulnerability adds to the attacker's Crit DMG (chapter recording, 2027-01-01). |

**Removing, cleansing, and stealing statuses**

- "N debuffs" / "N buffs" means **N random stacks** over all the removable statuses of that kind (user; `combat.removal_unit`).
- **Cleanse:** remove **random** debuff(s) from me.
- **Remove Buff:** remove **random** buff(s) from the opponent.
- **Steal:** take buffs from the opponent: they lose the stacks and I gain them.
- These are generic item-effect actions (`cleanse`, `remove_status`, `steal_status`) with parameters for how many statuses and stacks. "Random" goes through the seeded RNG.

## 6. Resolution pipeline (before combat)

1. **Validate placement:** every item cell is on a `1` cell of the mask; no overlaps; class/hero restrictions pass; starting equipment fits capacity; gear slot limits; pet activation cost ≤ 5. Each failure gives a clear message.
2. **Resolve item dots** for every effect (§4.2).
3. **Aggregate stats** per item and for the player (§4.3), with a full breakdown.
4. **Synergy report:** for every item, the effects it gives, the effects it receives, and from which item.

## 7. Combat

### 7.1 Timing

- Real-time, simulated in **ticks of 0.02 s** (user, 2026-11-06; was 0.1 s). [UNVERIFIED: real frame timing varies by item; keep tick length in config.]
- **No minimum cooldown** (user, 2026-11-06), but an item acts at most once per tick.
- **The hit queue** (user, 2026-11-06, measured on Primal Flame only): hits that come at once go out one every 0.02 s (`timing.hit_queue_seconds`): the hits of a multi-hit attack, "Activates Burn N times", crit repeats, and a weapon activated several times at once (by several items, or recast by hats; its second attack's hits wait for the first's). [UNVERIFIED for every other item: to be data-mined.] An item's own `stats.hit_spacing_s` replaces it for that item's attacks: Thunder Dragon 0.06 s (two chapter recordings, 2026-12-27), Meow Missile 0.2 s (one chapter recording, 2026-12-28).
- **Blizzard's Seal and Freeze come with its hit** (one arena recording, 2027-01-01; the card says "On Activation"): a miss, a hit on an Invincible enemy and a hit that Mithril Shield answers with its own Seal do neither. In the data they're `on_hit` effects, and a Sealed item's `on_hit` effects don't go off.
- **Cast time of items and gear** (`stats.cast_s`, `basic_attack.cast_s`; raid recordings, 2026-12-26, an assumption the game doesn't show): the attack or activation goes off that long after it starts, and the cooldown keeps running. On Attack effects go off with it, so a staff's spell starts when the staff lands (a miss too) and adds its own cast time. Extra hits and recasts add none; an attack still being cast at the end is lost. Only measured items have one: Primal Flame and Archwizard's Ring 0.5 s, Hunter's Bow, Shadow Hunter, Dagger, Archmage's, Wyrdwood and Training Staff 0.4 s, Friendly Dog 0.4 s (one chapter recording, 2026-12-28), Staff of the Sage, Maestro and Thunder Dragon 0.4 s (two chapter recordings, 2026-12-27), Ultimate Magic: Blizzard 0.4 s (one arena recording, 2027-01-01), Spark and Thunderstrike 0.3 s, Meow Missile 0.24 s (two recordings, 2026-12-28; its own "activate again" takes the cast time again, a hat's recast doesn't). `stats.activated_cast_s` replaces it when another item sets the item off: Thunder Dragon 0.2 s (one recording).
- **Cooldown refunds** (four raid recordings, 2026-12-28) [UNVERIFIED]: what "Refunds x% of Cooldown" gives past a full cooldown counts for the next one (`combat.refund_carries_over`).
- **"On Weapon Hit: x% chance to Attack"** (Friendly Dog and the like; one raid recording, 2026-12-28) [UNVERIFIED]: one roll per attack of the weapon, made by its first hit that lands, not one per hit (`combat.chance_to_attack_rolls`). Everything else "On Weapon Hit" (Dagger's refund, Gloves of Plague) counts each hit.
- **Repeats and chains of spells** (one chapter recording, 2026-12-27) [UNVERIFIED]: a hat's "activate again" on a spell without an attack comes 0.2 s after its last activation, one after the other (`timing.recast_seconds`); a spell set off by another spell's On Activation (Heavy Rain, Drizzle) comes 0.2 s later (`timing.spell_chain_seconds`). Heavy Rain's card: "Even when linked to other "Chain Magic" spells, it cannot activate itself", so such a chain never comes back to a spell already in it (`combat.spell_chain_returns`).
- **Measured numbers are readings, not facts.** What a recording gave is listed under "How sure we are" in `docs/combat-mechanics.md`, with its source and what would disprove it. My newest in-game evidence beats what's built, and beats the tests: change the rule and its tests, and tell me about the conflict.
- `stacks_flat` on apply_status is added after the inflict bonuses (Flameheart's +3 Burn). `atk_ratio_pct` adds points to an item's own ATK ratio (Archmage's Staff on spells: 1.2x becomes 1.6x, Maestro's +0.6x and Staff of the Sage's +0.4x too, all measured).
- **Cast time** (gear skills, `skill.cast_s`): the skill goes off that long after its timer fires, and the timer keeps its rhythm (Primal Flame: 8 s + 1.2 s cast → 9.2 s, 17.2 s …; user, 2026-11-06).
- **Triggered effects are not rate-limited by default.** Example: an item that gains block "when item under its dots deals damage", touching two weapons that hit in the same tick, gains block twice in that tick.
- **Exception: `on_dodge`** triggers at most once per tick, even if the player dodges more than once in that tick.
- Make per-trigger rate limits configurable, since more exceptions will appear.

### 7.2 Battle start

At the start of battle, resolve in this order:

1. Pet- and skin-spawned items that aren't in the bag yet fill empty cells (§4.5).
2. Stat changes, then statuses, then cleansing / removing / stealing.
3. Block, heals and HP loss, then Seal, then Block removal.
4. Damaging effects (Red Dragon) and activations.
5. Gear weapons' basic attacks, after every Start of Battle effect of both sides (owner, 2026-12-30). Normal items start on cooldown.

The exact order is `battle_start_priority` in `data/config.yaml`; ties go in bag order.

### 7.3 Damage, accuracy, and speed

- **Damage types:** weapon damage (with subcategories), skill damage, and status damage. Keep the type and subtype on every damage event so effects can filter on them.
- **Damage reduction** comes off the attacker's DMG % bonuses (three arena recordings, 2027-01-01) [config: `combat.dmg_reduction_mode`]: `blow × (Final DMG × (1 + bonuses% − reduction%) − reductions of this one hit)`, where the blow is base × crit. **Multiple sources add together** (10% + 15% = 25%). "On Attacked: reduce DMG taken by 40%" (Mithril Shield) is a share of the blow itself, and **damage taken can't drop below 25%** of the blow. Type-specific reductions (Attack, Burn, Poison, Spike DMG Reduction) add to the general DMG Reduction for that type.
- **Vulnerability** raises the attacker's side of that: `bonuses × (1 + vulnerability%)`, so an enemy without DMG Reduction takes `damage × (1 + vulnerability%)`. How it meets DMG Reduction isn't measured. Except **Critical Hit Vulnerability**, which adds to the attacker's Crit DMG (`1 + Crit DMG + Vulnerability`), and **Attack DMG Vulnerability** ("Increase DMG taken from Weapon by 100%"), which adds to the attacker's DMG % bonuses instead (one chapter recording, 2026-12-27) [UNVERIFIED: `combat.attack_vulnerability_mode`].
- **Accuracy:** each weapon has a hidden raw accuracy, which can go above 100%:
  `raw = weapon accuracy + attacker's Accuracy Bonus + attacker's Focus stacks − defender's Evasion (incl. Dodge stacks)`
  `hit chance = clamp(raw, 25%, 100%)`
  Clamping happens only at the end, so accuracy above 100% cancels out Dodge. Some attacks "always hit" and skip the roll. Floor and cap in config.
- **Cooldown:**
  `haste = item haste % + global Item Haste + Swift stacks`
  `cooldown = base_cooldown / (1 + haste) × (1 + Freeze stacks / 100)`
  with no minimum (user, 2026-11-06; an item acts at most once per tick). 100 Freeze stacks doubles cooldowns; there is no cap. Freeze applies to items only, not gear weapon skills. Stun pauses cooldowns.
- **Damage formula** (from the game's community Discord):

  `damage = (base × damage_modifier × crit + additional_damage) × (1 + final%)`

  - **`base`**: the weapon's or effect's ratio × ATK.
  - **`damage_modifier`** = `1 + Σ type% + all%`:
    - `type%` adds together all type-specific increases: Attack DMG Increase for weapon hits, Burn/Poison/Spike DMG Increase for that status, [Creature] DMG Increase for creature items, and item-specific % bonuses.
    - `all%` is All DMG Increase, including Berserk's DMG bonus (§7.6). It adds to the type bonuses, e.g. 56% Burn DMG and 6% All DMG give `1.62` for burn (damage numbers in two raid recordings, 2026-12-26; Berserk's part [UNVERIFIED]). Config: `combat.all_dmg_mode` (`separate` multiplies them, the old guess).
  - **`crit`**: 1, or `1 + crit DMG%` on a crit.
  - **`additional_damage`**: flat extra damage from effects, added after the modifier and crit, e.g. Erwen's Bow's "0.2x ATK per Swift stack", Plate Helmet's "15% of current Block". `final%` multiplies it too, as in the formula (official notes 1.34.0). In the arena the "x% of current Block" kind counts 20 times less (`pvp.block_dmg_pct_divisor`, measured).
  - **`final%`**: Final DMG dealt to Bosses (vs. bosses) and Final DMG dealt in PvP (vs. players).
- **Crits:**
  - Weapons start at 0% crit rate unless raised by items, gear, or Stat Details. **Crit Rate has no cap**, status crit rates included (user, 2026-10-22): at 100% or more every hit crits once, and effects that scale with Crit Rate keep growing (Archwizard's Ring too; user, 2026-12-14). Only effects whose text says "(Max N%)" keep a cap. Crit damage is uncapped. Default crit damage is +100% (×2).
  - Some statuses (Burn, Spike, Poison so far) have their own crit chance/damage bonuses; these are **added** to the global values.
- After the formula: reduction/vulnerability → damage-to-1 immunities → absorbed by block → remaining damage to health. Invincible holders take nothing.
- **All damage, weapon and status alike, goes through block first.**
- Exception: the Warrior hero **Rose**'s skill *Impale* makes her Spike, Poison, and Burn ignore block.

### 7.4 Output

- Winner, duration, remaining HP and block.
- Per-item damage, healing, block, and statuses applied, and how lucky each chance was.
- Timestamped event log, with Copy and Save.
- Monte Carlo mode: N runs with different seeds → win rate and distribution of damage per second.

### 7.5 Battle modes

The maximum battle duration is set per mode in config and can be overridden in the GUI.

| Mode | Duration | Rules |
|---|---|---|
| **Stage** | 30 s | One enemy. Enemies go berserk 20 s in, when the clock shows 10 (§7.6). If nobody dies by the time limit, it's a loss. |
| **Gauntlet** | 60 s total | 4 enemies in a row. My statuses carry over between fights. Battle-start effects trigger **only once**, at the start of the first fight. My HP and block carry over. **The 4th enemy is a boss.** |
| **Boss Rush** | 30 s, fixed | One fight like a stage (there are shop breaks between the bosses), and every enemy is a boss. Which chapters: see below. |
| **Arena** (built 2026-10-17) | 30 s, fixed | Against another player's build; always PvP (HP and Block ×20 for both, PvP Berserk at 15 s (user, 2026-12-14; it was 10 s), Final DMG in PvP). If nobody dies, the higher remaining HP % wins; if equal, the higher Block for its max HP (user, 2026-11-24; `pvp.timeout_checks`). The same goes for any fight against a player. |
| **Raid** (built 2026-10-20) | 15 s, fixed | Against a fixed boss; the result is total damage dealt (over several runs: the average, with the lowest and highest run). Boss final multiplier applies. The raid boss can't die, ignores Execute effects, and is immune to damage based on HP (`immunities: [execute, hp_based]`). Its hits are based on % of my max HP (92.5% over the fight if every hit lands, before Block and dodges; DMG Reduction doesn't lower them, config `max_hp_hits_ignore_reduction`), and when time is up I'm defeated, whatever protects me (config `timeout_kills`). **The boss is Sealed Manticore** (`raid_boss` in `data/enemies.yaml`), entered from in-game screenshots: 2 claws whose hits, Powerful Attacks included, land at the times recorded in raids (`schedule`), the fast bursts without an accuracy roll (`always_hits`: they never missed in fourteen recordings), a cast time per weapon (`cast_s`, an assumption shown when the weapon is selected; owner, 2026-12-26), and at 12 s the heart's attack and its 7-hit Powerful Attack while the claws get Sealed; 40 hits in all. Each hit's share of my max HP comes from two raid recordings (owner, 2026-12-25): Rampaging Claw 1% / 4%, Chilling Claw 1.5% / 5.5%, heart 10% / 2%. Its two traits aren't entered, and whether raids have Berserk isn't known, so it's off. A raid bag has no shop items in game (only gear and starting equipment): the Battle tab warns and Optimize leaves them out. Pets can't be on in raids (owner, 2026-12-25; config `pets: false`): the battle and Optimize play the build without its pets and the items they put in the bag, and Raid pages grey out the Pets box. The build keeps its pets for the other modes. |
| **Sandbox** (Testing; user, 2026-12-12) | 30 s, can be changed | One fight where anything can be set. |
| **Target dummy** (Testing; user, 2026-12-12) | 30 s, can be changed | Never attacks and can't be beaten; the result is damage and damage per second. |
| **Endless Tower**, **Double Up** [LATER] | 30 s | Two heroes at once. Their layouts are in config (`endless_tower`, `double_up`); their monsters aren't entered, so they can't be fought yet. |

**Chapters** (user 2026-10-20, updated 2026-12-13; config `chapters`): **225 chapters** (not 120). Players always see "round", the word the game uses ("Best Round 7/12"), never "wave" (owner, 2026-12-25; checked by `tests/data/game-words.test.ts`); here and in the code a wave is the same thing. A chapter has 12 waves; on the in-game wave map they sit in three rows of 4 that the owner calls **lines**, snaking left-right-left, with a **boss at the end of each line** (waves 4, 8, 12). Chapter 1 is a short intro (6 waves, bosses on 3 and 6). Boss Rush (5 bosses, one line): chapter 6 is the first, then 10, 15, 20 … (owner 2026-12-14; 5 is a normal chapter). The first ~25 chapters are irregular and the owner doesn't care about them. **Cycles:** from chapter 10 to 150, a stage has the same monsters and items as the stage at the same position 25 chapters earlier (112-4 = 87-4 = … = 12-4); chapter 151 starts a new 25-chapter pattern (new monsters) that runs to 225 and never matches 1-150. Between cycles only raw power and **some item values** scale: Suspicious Claw gives Spike 6 on 12-4 but 13 on 112-4. Cross-cycle scaling is [LATER]: the owner is checking whether that growth has a cap (if it does, the sim may focus on chapters 120+, where it matters). The Discord bot collects chapter monsters into `data/chapter_monsters.yaml`, but battles don't use them yet [LATER], so the Battle tab says a chapter's enemies aren't known and a stand-in is fought. A full playthrough is [LATER].

Typed-in enemies (simple stats) can have attacks that inflict statuses on hit, and attacks that deal a % of my max HP.

Battles in all modes are deterministic given the seed.

### 7.6 Berserk

From my observations (not on the wiki):

- At **20.00 s** on the battle timer (**15.00 s in the Arena**; user, 2026-12-14), which is when the game's clock, counting down from 30, shows 10 (two chapter recordings, 2027-01-01; it was built as 10 s in before; the Gauntlet still uses 10 s in, unconfirmed), Berserk starts at stack 1: **+25% DMG, +25% Item Haste, +0% Accuracy**.
- Each further stack adds **+5** to each of those three (stack 2: +30% / +30% / +5%; stack n: +(20 + 5n)% DMG, +(20 + 5n)% Item Haste, +5(n − 1)% Accuracy).
- One more stack **every 1 s**.
- **Who:** in chapter modes (Stage, Gauntlet, Boss Rush) only the enemy goes berserk. In PvP both sides do.
- Enemies with the trait *Short Time Limit* never go berserk.
- The start time, per-stack values, and interval all live in config. Berserk adds to the existing stats the same way other % bonuses do: DMG into All DMG, haste into haste, accuracy into raw accuracy.

## 8. Web UI

- **Bag grid** rendered from the mask; unavailable cells clearly greyed out.
- **Sidebar** (user, 2026-12-12): the pages **Profile**, **Build**, **Battle**, **Optimize** and **Puzzle** in one list at the top, and under it one entry per mode (Chapters, Arena, Raid, Endless Tower, Double Up, Testing) (Discord suggestions, 2026-12-27 and 2026-12-28). Picking a mode stays on the page you're on, and one highlight slides from pick to pick. A reload opens the page you were on (Discord suggestion, 2027-01-02). Then Developer (Item editor, Monster builder, Data). It also has the Tutorial, Export / Import account and Settings; there is no top bar (2026-12-24). At the bottom it says the version number and the day of the last update, filled in when the site is built. Every pull request merged into main is one version (the merges are counted, so nobody types a number), and its patch notes on Discord carry the same number (2026-12-30). Hidden, it's a thin strip with the same two lists as the game's icons (2026-12-25). Opening and closing it beside the page, the page's boxes slide along with its edge (Discord suggestion, 2027-01-02). A setting puts both lists on the page instead: in the Build box, and in a bar at the top of the other pages (2026-12-28). Windows up to 1100px wide always have the strip, and ☰ opens the sidebar over the page; so it does on phones.
- **The Build page doesn't scroll** (user, 2026-12-13): it fits the window, and only the item list scrolls. Gear, pets, skins, skill links and blessings are picture slots; a click opens a picture picker beside the slot; it closes a moment after the mouse leaves it, or at once on a click elsewhere. **Clear all** asks right at its button and leaves the storage unless its box is ticked (Discord suggestion, 2026-12-28). The **coin** in the Items box shows what each shop item costs, bottom right under its picture (off by default; same day). Clear all is an icon button at the bag's bottom right. The bag has the same room around it whatever is selected, so it never moves; what a selected item is called stands beside the box's title (2026-12-30), and what the keys do with it is in that name's tooltip (Discord suggestion, 2027-01-02). The list of saved builds can be searched by the items, gear and pets in them, short names included (same day). A skin's picture has a tick for its quest, and its text has the numbers of its star level where `data/skins.yaml` knows them (`at_stars`). The Items box's **Stats** tab lists the build's stats: typing over one shows what every item does with it, and the fights use it until it's reverted; it's never saved. On phones buying an item brings its details into view. Only as many **enhanced slots** can be marked as the hero's skill enhances (blessings included).
- **Puzzle page**: four parts, picked at the top: **Arena puzzle**, **Random puzzle** (the owner's name for the placement puzzles, 2026-12-30), **Best builds** and **Build ladder**. On Discord they are the daily arena puzzle and the daily random puzzle, each with its own channel; results and leaderboards share one.
- **Arena puzzles** (the owner and players in Discord, 2026-12-29; `src/engine/arena/`): everyone in a league plays with the same account, so only the build decides. Its HP, ATK and Initial Block have the ratio of real accounts (`rules.stats`, the owner, 2026-12-30: "are you using real stat ratios"): ATK is 16.7% and Initial Block 27.7% of the HP, the middle of two real accounts, and the ×20 HP and Block of PvP comes on top. The leagues (`data/arena_leagues.yaml`, stars from the owner): **Master** (all heroes 8★, pets 5★, artifact 4★, PvP auras 2★), **Diamond** (epic heroes 8★, legendary 4★, pets 4★, artifact 4★, auras 1★) and **Platinum** (epic 4★, legendary 1★, pets 3★, artifact and auras 0★). [UNVERIFIED], picked to have something to play with: rare heroes 8 / 8 / 6★. Mythic gear: at most 6 / 4 / 1 pieces, the most of each weight class (below). **Random** rolls every hero's, pet's and gear piece's stars and rarity from the day, the same for everyone. You pick any hero, gear (the same ring or glove twice too), pets, skill links, blessings, skins and items the hero can buy (no starting equipment); you start from a copy of the target. **Score** = half the win rate against the target (4000 fights), half the average win rate against the league's other builds (400 each; an opponent who wins or loses all of the first 100 isn't fought further). How achievable the build is (below) doesn't change it; both sides are fought from, so a copy wins 50%. The owner, 2026-12-30: "increase sample size so that having a direct improvement in the bag does not cause a decrease in performance": luck alone moves a score by about half a point (it was 5). The page shows the score grey after 100 fights each and refines it; only the final one can be my best. The Discord bot fights a quarter as many (`arena.fights_pct`), so its score can differ by a point. On a day without a draw from the build ladder (below) the opponents are the league's builds in `data/arena_builds.yaml`, and the target is the best of them on half of the days. A build with 80% of the items of one in the league is known already: it gets a score, but isn't saved as your best. An item dragged off the bag to another box of the page is taken out, as on the Build page (`DragOff.tsx`); in a placement puzzle it goes back to the storage. **Copy my best for Discord** copies a code (`OGA1.…`) with the whole build; links are `#puzzle=arena`, `#puzzle=arena-<league>-<day>`, a code, or `#puzzle=best`.
- **The day's opponents come from the build ladder** (the owner, 2026-12-31: "choose one of the current top builds and a random subset of like a top chunk of the builds in its weight class ... maybe max is 5-6 mythic then diamond is 2-4 and plat 0-1 like idk just find a good balance"; `src/engine/arena/draw.ts`, `bot/src/arena-draw.ts`). A ladder build's **weight class** is its number of Mythic pieces: Master 5 to 6, Diamond 2 to 4, Platinum 0 to 1 (`mythic_gear` in `arena_leagues.yaml`; the last number is also the most a player may use there). The rest is [UNVERIFIED] and in `rules.draw`: the best half of a class by Elo can be drawn, at least 12 and at most 20 builds, nearly the same ones once. In the puzzle everyone has the league's account, so they first fight each other with it (100 fights each); one of the best 3 of that becomes the target, never the same as the day before, and 8 others are drawn at random. Skill links and blessings the league doesn't have are left out; a build that doesn't fit even then, or costs more than the ladder allows, isn't drawn. The Discord bot does this once, in the evening (UTC) before the day, and publishes it with the ladder's results, so the site and Discord have the same puzzle and nothing that happens on the ladder changes a day that was drawn. A class with fewer than 6 builds plays with the league's own builds that day, and so do Practice and Random. When the page can't load the draw it says so and offers to try again: other opponents would give a score Discord doesn't agree with.
- **Check** (the owner, 2026-12-30: "add a check button rather than always testing on every move"): both puzzles only fight when it's pressed, for the bag as it is then. The arena shows a score once every build has been fought 100 times ("make it 100 battles per target"), and goes on to 4,000 against the target and 400 against each other build; only then can it be my best. Every change needs another check: gear, pets, links, blessings, skins, slots and the bag. A build whose pets need more than the 5 pet slots is refused, also from a code.
- **The arena puzzle's bag** (the owner, 2026-12-30): beside or under it is a **storage**; what lies in it isn't part of the build and costs nothing. The **pets' items** are in the bag as shadows to move around (in the random puzzles too), and don't count for the realism. With Venom's or Cecilia's skill a button marks the **enhanced slots** they work on, in both puzzles; codes and links carry them. A finger selects what it touches and never hovers.
- **Regular build codes in the puzzles** (the owner, 2026-12-30: "let me do regular exports from the puzzles to test the builds in the regular simulator", "imports too"): **Export** in both puzzles, and in the window of any build of the league or of the opponent, makes a normal build code. The puzzle's profile is in it unless it's unticked, because stars, skill links, blessings and HP / ATK / Block belong to a profile; with it the build fights in the regular simulator exactly as in the puzzle. **Import** opens a normal code: in the arena puzzle at the league's stars and rarities, with what the hero can't have there left out and named (a code without a profile keeps the skill links and blessings only for the same hero); in a random puzzle the dealt items go where the code has them.
- **Blessings and skins in the arena puzzles** (the owner, 2026-12-30: "I also can't pick blessings or skins in the arena puzzle"): up to 5 blessings of the hero, the class or everyone (a unique one once) and 2 skins with a skill the hero can use. Rarity, values and stars are the league's, all [UNVERIFIED]: blessings Mythic / Legendary / Epic (Master / Diamond / Platinum) in the middle of the rarity's range, or the best rarity below it that they come in; skins 5 / 2 / 0★; Random rolls them for the day. HP blessings add to everyone's equal HP. A skin quest about the bag needs that bag; any other counts as done. Skins that only give coins (`shop_coins`) add them to the realism's start and take them off the cost. The league builds pick theirs in the same search.
- **Any battle of a score** (the owner, 2026-12-30: "show me breakdowns for any build i select in the sim. Let me pick any of the battles you run"): clicking the target or another build of the league shows that build and the first 100 battles I fought against it, won or lost and how long, and the Battle page's breakdown of the one picked (the first lost one to start with). Fights from the opponent's side are shown from mine: with the order of the sides turned round a fight is its exact mirror image (`tests/engine/both-sides.test.ts`). The random puzzle's **Details** picks among its 100 fights the same way.
- **The simulator's own builds** for a league always have Mimic (the owner, 2026-12-30: "You need to put mimic on every enemy build"; `simulator_pets` in `arena_leagues.yaml`). Players' builds don't have to.
- **Best builds** (the owner's goal: "the perfect build for each stage of progression"): the best build of each league side by side, with its gear, pets, links, skins, blessings, rating, what it wins against each other build, and its **starting equipment**. The best is simply the strongest, however achievable; the search only leaves out builds under 42.5% achievable [UNVERIFIED]. **Try it** opens a build in its league. `npm run arena-builds` finds them (`data/arena_builds.yaml`): builds change and fight each other for several rounds, and each round's best have to win against the best of the rounds before. They're the best found, not proven the best there is.
- **Build ladder** (the owner, 2026-12-30: "make it a system where each build fights each other some 50 to 100 times on the server and this live updates 24/7 when we add new builds"; `src/engine/arena/ladder.ts`, `bot/src/ladder.ts`): arena builds that only server admins add, with `/ladder add` in #mod-channel, plus the ones in `bot/ladder-builds.yaml` (counters to the arena puzzles, thought up by hand, real players' builds read from pictures of their bags, and 13 "Maxed" builds with everything at its highest; one whose code changes there takes the old one's place). It's one list for everyone, without leagues ("Realistically players don't fit perfectly into our 3 categories ... merge the 3 catalogues (leave puzzles alone) and just score each build"): the bot's server fights every build against every other one with the regular arena fights, 100 per matchup and half from each side; a matchup won every time is decided after 50. **Each build keeps its own account** (`src/engine/arena/account.ts`): its stars, every gear piece's rarity, its weapon's +x ("account for extra weapon levels like mythic+4"), artifact, PvP aura, skin and blessing rarities come from its code, or from the league of a puzzle's build. **HP, ATK and Initial Block** come from its gear and where its levels went (the owner, 2026-12-30: "make sure we can input the stat types we want when entering a build, add a slider from the min to max values for the given gear in the build"; `gear_stats` in `arena_leagues.yaml`, `statRange` in `account.ts`). Measured on 9 stat screens of two real accounts: a stat is its base x (172.8% + the gear's own lines, like "HP +25%") x its levels. HP lines raise Initial Block too; shield and glove levels raise only HP (up to x1.4), weapon and ring levels only ATK (up to x1.34), no level raises Block. **Enter a build** on the ladder page reads a code, has a slider for HP and one for ATK from the lowest to the highest this gear can have, shows the coins, and copies the `/ladder add` command; a build without picked stats has both in the middle. How big the account is stays the same for all. Blessings are in the middle of their rarity's range. **Elo** (the owner, 2026-12-30: "an elo system like chess where its 10x skill logarithmic about 400 points. Make sure top builds land around 2500"; `src/engine/arena/elo.ts`): 400 points more means 10 wins for each loss, so builds with little gear are told apart as well as the top ones. Because everyone has fought everyone, it's worked out from all results together and not game by game: the order builds joined in doesn't matter, and a new build changes everyone's rating without fighting old matchups again. The best 5 are 2500 on average (fewer in a short list). **Builds of a kind count as about one opponent** (the owner, 2027-01-02: "I don't need 10 trixie builds in the ladder to make it seem like the final boss. Elo needs to be calculated in a way to mitigate that"; `countsOf` in `elo.ts`): a build counts 1 / (itself + how alike each other build is), in every matchup of everyone. Alike goes by what they win and lose, not by hero: how much of the matchups that go better or worse than their ratings say they have in common. So ten builds that beat and lose to the same things move the others about as much as one; each still has its own place and Elo. Nothing is fought again for it. A build that never loses is kept in reach by a slight pull to the middle [UNVERIFIED]. A new build only counts once it has fought everyone. **A glitchy build** (the owner, 2026-12-31: "if builds are glitchy just stop, remove, and report to the submitting") is taken out at once, and whoever added it is pinged with the reason: one whose effects loop without end, or whose fights crash or finish no battle for `stuck_s` seconds. After a crash each of the two builds is tried on its own; when both work, the matchup is tried once more and then the newer one goes. When even a known good build can't fight, it's the server's trouble and nothing is taken out. After an update that changes fights (a fingerprint of the engine and the data, `bot/src/ladder-rules.ts`) every matchup is fought again, with the old results shown until then. While anything is left to fight the top of the ladder says it's calculating, why, how many matchups are left and about how long; #mod-channel hears when it starts after an update and, with the new top 10, when it's done (the owner, 2027-01-01: "I need a text at the top of the ladder saying that its calculating, also tell me in discord since we already show the results"). **Kinds** (the owner, 2027-01-02: "Add the tags too", a player's idea; `src/engine/arena/kinds.ts`): each build has tags for what kind it is, as small pills on its card and in its window. Nobody types them in: the server works them out from 20 fights against its league's first five builds and 4 against a copy of itself, with its name and its cost, and again after an update. A status (Burn, Spike, Poison) or the own hits of its **Weapon**s, **Spell**s or **Creature**s count when they deal a quarter of its damage; **Freeze** and **Stun** when it puts 200 or 5 stacks on the enemy in a fight; **Execute** when a third of its wins end with one; **Stall** when a fight against a copy of itself lasts 25 s and it gains 3 times its HP in Block and healing. All numbers [UNVERIFIED], picked so that builds get what their makers call them. Server admins can give a build another name with `/ladder rename` (the owner, 2027-01-02: "Yes allow that"). The site shows only the results, as small cards with the whole build and its weapon's +x (the owner, 2026-12-31: "I need the +4 to be visible on the page along with the same for all other builds"), best first, with the stars of its pets, skins and skill links and every blessing. A click anywhere on a card opens **the build in full** (the owner, 2027-01-01: "Let me click on one of these builds to see a full breakdown of the matchups and exact stats and gear and stuff"; `src/ui/components/LadderBuild.tsx`): every matchup, the hardest first, where a click opens that build; Elo, coins and where they come from, HP, ATK and Block and every other stat; gear, pets, skins, links, artifact, auras and blessings by name; and each item's exact numbers, with what the pets and skins put in the bag. **Try it** opens a league's build in the arena puzzle, **Export** gives one with its own account as a regular code. They come from one file on the branch `ladder-data`, which an open page reads again every minute (GitHub can hold a file back for 5 minutes). There is no "best build to beat" in it (the owner: "Don't have a leader").
- **Searching the build ladder** (the owner, 2026-12-30; `src/ui/state/ladderSearch.ts`): by text (everything in a build), by a lowest and highest for every number, by **kind** (in Filters, 2027-01-02: with more than one picked, a build has to be all of them), by **Loses to** (in Filters, 2027-01-02: pick a build, and only those that lose more than half their fights against it stay; it's dropped when that build leaves the ladder), and by **My Mythics**: the Mythic pieces I have, and my extra Mythic copies as one number, because they can be moved between weapons. A build fits when I have each of its Mythic pieces and enough copies for its weapon's +x; one copy per + is [UNVERIFIED] [config: `gear.mythic_copies_per_plus`]. It sorts by Elo or any other number, both ways; the place on a card is always the one by Elo. Nothing is filtered at first, and the last settings are kept in the browser. They have nothing to do with the profile.
- **Ratings of the leagues** (everywhere but the build ladder; the owner, 2026-12-29: "a dynamic elo system like what I think osu has. Like each build you beat gives some score based on how strong it is against the rest of the meta"; `ratingsOf` in `src/engine/arena/groups.ts`): a build's rating, shown as 0 to 1000, is what it wins on average, each opponent counting by its own rating, worked out until nothing changes. It orders a league, decides who leaves it, guides the search, and weighs the opponents in the second half of a player's score. Every table is rated from scratch, so when a build's counters join and it gets worse, the builds that beat it get worse too.
- **Builds of a kind share their weight** (the owner, 2026-12-29: "builds that all lose to the same thing get grouped down into a lower weighting when testing against the mass meta builds. This prevents a hard counter to a common build from seeming super god"; `src/engine/arena/groups.ts`): in every average over a league (a score's second half, a league's order, the search), a build counts 1 / (itself + how alike each other opponent is). Alike = the overlap of what two builds lose to and how badly, the tested build included. Ten builds with one weakness count about as much as one build; a build that beats everyone still gets 100%.
- **`/builds` on Discord** (the owner, 2026-12-29; `bot/src/arena-builds.ts`): every league's builds to pick from, then one build's full setup and a link that opens it (`#puzzle=OGL1.<league>.<build>`, which keeps working when the league changes).
- **Players' builds as opponents** (the owner, 2026-12-29: "add top user builds from each day as some of the new meta competitors"; `src/engine/arena/standings.ts`): after each day the Discord bot takes the 3 best players' builds of every league with a score of 75 or more (the owner: "Winning half the time sucks, make it 75%") and puts them in the league with their name, in one pull request that it keeps up to date until it's merged. A league holds 16 builds; when it's full the simulator's weakest leave first, down to 4, then the weakest of all [UNVERIFIED numbers, `arena_leagues.yaml` and `bot/config.yaml`]. The file's `from` day keeps the puzzles of the days before unchanged.
- **Cost, maximum and achievability of an arena build** (the owner, 2026-12-30: "no fixed coin limits. We need a realisticness score", then: "The coin value is a constant thing. Just add a percentage achievability score beside the cost. And make the maximum cost dynamically change based on the items im getting and the number of rerolls it should take to get there and the average mimic earnings per reroll"; `src/engine/arena/realism.ts`, `shop-run.ts`; "realism" in the code): the page shows `139 / ~130 | 65% achievable` (the cost, the suggested most described below, and the share). The **cost** is the items' values as their details show them, nothing added for rare items or rerolls, **less the coins its skins bring in** (the owner, 2027-01-01: "You aren't accounting for skins that give coins in the total coin cost. You aren't accounting for selling blood moon familiar for 1 coin each if they aren't useful in the build"; `priceOf`): what a skin's skill gives at its stars (`shop_coins` in `skins.yaml`), and what a skin puts in the bag that has no room there, at what the shop pays (a Blood Moon Familiar: 1 coin). Familiars that fit in the bag at the start of battle fight along and aren't sold, and there are none when the skin's quest isn't met. The same coins are there to spend on the shopping trips below. **Gear that isn't in the bag is sold** (the owner, 2027-01-01: "you can sell gear for 1 coin each in the shop, so mainly we can sell rings for stall builds that dont want to hit into spike, and this raises our coin cap as well"; `soldGear`, config `shop.gear_sells_for`): each equipped piece a build leaves out of its bag gives a coin to spend, and raises what the build should and can cost by one. It doesn't lower the cost too, so it counts once. The piece stays equipped, so its HP and ATK lines still count [UNVERIFIED]; on the ladder its picture is grey. **Skills that change the shop count** (players, 2026-12-31): Master Negotiator, a hero's own or linked, gives every shop a 15% chance of one more item on sale (`shop.extra_sale_pct` in `heroes.yaml`) [UNVERIFIED: every shop rolls for it, rerolls too]. **What a skin's quest takes away counts too** (the owner, 2026-12-30: "you need to consider the cost of the armor sacrifice to activate it"): Red Sun Rebecca's armor of Rare grade or higher, at the price of the cheapest set that covers the quest's 8 slots (the owner's screenshot; `quest_check.sacrifice` in `skins.yaml`, `src/engine/arena/sacrifice.ts`), where a piece may stick out over them [UNVERIFIED], and only for a bag with a Legendary Sword, because without one the skin does nothing. Dream Eater Trixie's 30 coins of creatures cost nothing ("once you get the 30 coins of creatures you can just sell it and continue"), so in the arena her quest counts as done without them in the bag. The **maximum** is how many coins' worth of these items a good player really ends up with, and the percentage is that share of the cost. Both come from the same shopping trips: the simulator goes shopping for the build 100 times, from 52 coins (more with skins that bring some in) until they run out, and takes the average. A click opens a box (Discord suggestion, 2027-01-02: not a notification, "add more visual", "explain the routing"; `AchievableBox.tsx`): the share as a bar, the cost, rerolls and merge coins, in how many of the trips the whole build came together, **the way there** (starting equipment, then in which shops its items turn up on average and how often, and what takes luck), what is usually merged instead of bought, and one bar per trip. (Until 2026-12-30 65% of the value counted as fully achievable, which made the maximum half as big again; the owner: "there's no way a 180 coin build is realistic".) Beside it there's a **suggested most for the class and the build's own Mimic** (the owner, 2026-12-30: "for each build we need a suggested max coin limit ish for each class ... not a hard limit tho"; 2026-12-31: "the coin cost needs to be dependent on the build's mimic level"; `class_coins` in `arena_leagues.yaml`): what a good player brings home with the best 1 in 10 of that class's strong builds, to the nearest 5. For a Warrior, Ranger and Wizard that's 80, 90 and 85 coins without Mimic, up to 135, 130 and 130 with a 5★ one. The build ladder, the puzzles and Best builds show `142 / ~130` and colour a cost above it; the maximum is in the box a click opens. The simulator's own league builds never cost more than that; players' builds may. **Joining the build ladder** has a check (the owner, 2026-12-30: "show the realisticness score and if its below 5% add a confirm before adding and if the coin cost is impossible by your understanding mr claude, block that shit"): `/ladder add` and Enter a build show the **realistic score**, in how many of the 100 trips a good player gets at least 75% of the build [UNVERIFIED] [config: `close_enough_pct`]; below 5% (`ask_below_pct`) it has to be confirmed (`sure:yes`); and a build that costs more than any run brings in with its Mimic is refused, also by `/ladder puzzle-builds` (`coins_most` [UNVERIFIED], just over the luckiest trips: 130 coins without Mimic or at 0★, 140 at 1★, 145 at 2★ and 3★, 155 at 4★, 190 at 5★). The arena puzzles don't take an entry above it either (`playIssues`), and it joins no league. Builds already in the ladder stay. For the score, it's only information: it changes neither the score nor the ratings nor who's in a league (the owner, 2026-12-30: "dont give score multiplied by achievability. you set a build once and then it can stay forever until you choose to change it. a low score doesnt make a build worse, it just means you should try longer until you get it"). The shop's rules are in config `shop`: four slots, 20% each for common, uncommon, rare, epic and merged items; merged ones always on sale, evenly uncommon, rare or epic (none was Legendary in the owner's two videos); 8% of the others on sale (measured in them). It buys what the build needs, whole or as parts. **Mimic** and **Geezer** only help when they're among the build's pets, at the league's stars: Mimic pays for every merge from 1★ (nothing at 0★: the coin is its 1★ effect), so sale items that can be merged are bought for profit too, and because real players get clearly more out of it than these trips do, they get 5 to 40 coins on top by its stars (config `merge_coins.extra_by_stars`) [UNVERIFIED]; Geezer opens a shop of 3 or 4 merged items, one free, with 3 free rerolls at 4★. It starts with the best **starting equipment** for the build within the Supply Ability, which Best builds shows. Assumed: without Mimic parts still merge in the end, just without coins; coins from auras, Goblin Scientist and Mini Mimic aren't counted.
- **Placement puzzles** (Discord idea, 2026-12-29): a hero, an empty bag and a big **storage** beside it (below it where that gives bigger cells) with every item in it. The score, the wins or damage and the breakdown show from the first item in the bag, next to how many are left (owner, 2026-12-30), but only a full bag can be my best or go to Discord. Every score is the average of 100 fights, and Optimize judges every arrangement it tries on 100 others (same day; up to the daily puzzle of 2026-12-30 its search had 8). **Empty the bag** puts them all back, Delete puts back one. A **Breakdown** under the scores (owner, 2026-12-29) shows what each item and status did, averaged over those fights: its share of my damage, the stacks, healing and Block it gave, how many items its dots work on, or that it does nothing there. It turns into picture tiles when the lines don't fit, and **Details** opens the Battle page's breakdown of any of the fights. Putting an item down leaves it open; clicking or hovering an item shows that item's details instead. The bag has 26, 32, 38 or 48 slots: the class's bags, drawn from the seed (the storage and the sizes: a player's ideas, 2026-12-29; daily puzzles up to 2026-12-30 keep 48). A smaller bag gets the gear and as many of the items as fill about 90% of it, the cheapest left out first. From the daily puzzle of 2027-01-01 on, and in every practice puzzle, the items are those of a build people really play (`data/real_builds.yaml`; owner, 2026-12-31, of the bags before: "the builds are all abhorrent"): players' builds, the build ladder's best and the owner's three for chapters. `npm run real-builds` adds new ones from the build ladder and the arena builds; each counts from its `since` day, so no puzzle that's live changes. Which hero comes up is drawn first, and a daily one has a rest of 4 days. A chapter build asks for the most damage to the target dummy in 30 s (it goes Berserk at 10 s, like a chapter enemy), any other to **beat an opponent** by Arena rules: another real build (it fights as it would in the Arena, Celestial Shield included), with its HP and ATK set so the bag as dealt just loses. A click on it opens its build in the same window as an arena puzzle's builds, with my last fights against it beside it (a player's post, 2027-01-02). The daily puzzles before that dealt the simulator's own strong builds (`data/strong_builds.yaml`). Builds marked `by_hand` are players' own ideas, with artifact, pets and Mythic gear where they need them (the owner's three for chapters, 2026-12-29: Thunder Dragon, Execute, Belladonna's Tear; examples, not rules), and `npm run strong-builds` keeps them. **Optimize's own arrangement counts as 100**: damage as % of its damage, or 100 plus how much better my match score is. **Today's** puzzle is the same for everyone (UTC day) and doesn't show Optimize's arrangement; **Practice** ones do. **Copy my best for Discord** copies a code (`OGP1.…`) for the bot's `/submit`; `#puzzle=daily`, `#puzzle=<seed>` and `#puzzle=<code>` are links. A code says whether the game data changed since. The browser remembers the last 20 puzzles.
- **Strong builds**: `npm run strong-builds` makes them (about half an hour): Optimize swaps items from a random start round one theme until the build beats the ones before it, and then again against each other.
- **Battle tab** (user, 2026-10-20): the sidebar's mode decides the fight. **Arena**: PvP against a build only (one of mine, a copy of mine, or a build code; both bags can be rearranged). **Raid**: the raid boss. **Chapters**: pick the chapter and one of its enemies. **Testing**: sandbox or target dummy. HP / ATK / Block are typed in here, on the tiles beside my bag. Items moved in the Battle tab are a try-out: Keep puts them in the build, Undo forgets them. Under each bag, **Edit** opens that side on the Build page and **Add items** opens the item list for the try-out (tester, 2027-01-01). **Detailed stats** (HP / ATK / Block, every calculated stat, every item's final numbers with its breakdown) of both sides open in the Fight box's place and scroll there, with both bags and setups still in view (Discord suggestion, 2026-12-28); phones fold them under each side. **Max Everything** on the opponent's side maxes that build, and the same button undoes it. On my side a pet's chip turns it on or off in the build; the artifact, blessings, skins and auras switch for the fights there only (same day). The results show my breakdown and the opponent's side by side. The Build tab has no Stats box.
- **Searching** (items, starting equipment, builds, the item editor) goes word by word: "h b" finds Hunter's Bow (each word typed starts a word of the name, in order); text inside a name as typed matches too.
- The **opponent** is edited right on the Battle page (2026-12-24): its hero, stars, blessings, gear, artifact, pets, skins, skill links and auras are the Build page's picture slots, any hero and any stars, without touching my account or the saved build it came from; it can also start empty. My side shows the weapon's artifact and its stars. Its storage, bag size and enhanced slots are still changed on the Build page.
- The border around the bag grows only for item cells outside it, never for dots (turning an item doesn't shift the bag); dots further out aren't drawn.
- **Optimize is made for its mode** (user, 2026-12-24). **Arena**: beat the saved builds I tick, always by Arena rules. **Chapters** and the **sandbox**: beat the enemy picked on the Battle page with the most HP left, by that fight's rules. **Raid** and the **target dummy**: the most damage, shown as % more than the starting build. A raid build never gets shop items: only gear is moved and starting equipment swapped. **Endless Tower** and **Double Up** say they can't run until their monsters are entered.
- **Placement table** (Discord idea, 2026-12-29): `data/placement_table.yaml` says what each dot connection ("giver>target") is worth, for damage and for beating an opponent. `npm run train-placement` makes it: it fights random arrangements of bags (three in five hold a real build's items, one a strong build's, one random ones), adds the player entries officials approved (`tools/placement/entries.txt`, one puzzle code per line), learns by ridge regression, and keeps a new table only when it orders unseen puzzles better than the old one. The table is an average over all kinds of bags, and against an opponent it knows weapon builds far better than Burn, Poison or Spike ones. So Optimize first **tries out the bag** (owner, 2026-12-31): up to 64 arrangements with 4 fights each, at most a tenth of its fights, which correct the table's numbers for this bag (`src/engine/placement/tryouts.ts`). Then it compares thousands of arrangements by them and fights with the best 8, three times over, each round correcting the next. No AI runs anywhere, and nothing costs anything per use.
- **Optimize options** (user, 2026-10-20): 0 builds to try tests my build as it is. Opponents can be **weighted** (a weighted mean of the scores). Several runs: parallel, series, or **parallel then series / series then parallel**, a first runs and b of the other kind from each one's best (3 and 3 = 3 + 9 runs).
- **Window sizes** (tester, 2026-12-25): from 1481px wide the Build page fills the window; the border between the bag and the items can be dragged (double click puts it back; the only line that can be dragged until the boxes are arranged, see below); the bag's cells (40 to 120px) and the picture slots grow with it, and with compact Gear the bag runs down beside the Gear box. A page zoomed in on a computer never turns into the phone page; its boxes go one above the other instead.
- **Arranging the boxes** (tester's post, 2026-12-29; replaces "only this border can be dragged"): from 1481px wide, an icon beside the build list turns arranging on. Each box can be dragged to a side of another box, to an edge of the page, or onto a box's middle to trade places; every line between boxes resizes them. Item details can get a box of its own, else they open over the side away from the bag. Reset puts everything back. The random puzzle and the arena puzzle have the same icon beside their tabs (a player's post, 2027-01-02), for the score, the breakdown and item, the bag, and the arena puzzle's items. Each page's arrangement is saved with the settings (`arrangement`, `puzzleArrangement`, `arenaArrangement`, `src/ui/arrange.ts`); boxes the player made small scroll. Narrower windows and phones keep the usual places.
- **Phones** (user, 2026-10-20; narrow and upright, or narrow and touch): one section at a time, in order (Profile → Hero & blessings → Gear → Pets → Skins → Opponent → Items & bag → Fight), with Back / Next. Holding an item in the list picks it up without the list scrolling (2026-12-30).
- **Build box** across the top: one dropdown of saved builds with a search box; the **temp build** first (a scratch build that isn't in the list, kept as it's edited until it's saved under a name); per build a white pencil (rename, and which game mode it's for: the open mode's builds come first in the list, 2026-12-28, then each other mode's under its own heading, 2026-12-31), green arrow (save over) and red bin (delete), each asking first; the list / grid toggle in the open list shows each build's bag under its name. The open build's name always shows whole, with a yellow dot for unsaved changes; on phones it has the line to itself (owner, 2026-12-31). The list stays inside the window, and on phones the page behind it stands still. Beside the list a "+" starts a new build, with the equipped gear already in its bag (2026-12-31), and Save saves; under it Import (a code, or a screenshot), Export and the bag as a picture, each with its own icon (Discord suggestions, 2026-12-30).
- **Searchable item browser:** search by name (also abbreviations like "hb" and nicknames), filter by class, hero and tag. Pictures only (a slider in the box's title sets how many per row, all the way left fits every item on one screen; 2026-12-31), or a list with names. Gear and pet / skin spawns aren't listed (picking gear in the Gear box places it). A **Sort** menu: alphabetical, value (cheapest first), rarity (common → legendary; hovering it offers one rarity only). The starting equipment tab has the same search and filters. Class and hero restrictions visible on each entry; items that still need a shape are marked.
- **Placement:**
  - Clicking an item in a list puts it straight into the first free spot, turned if it only fits that way (owner, 2026-12-30); if there's none, a message says so for 5 seconds. Settings can make a click pick it up or only show its details instead; Ctrl+click and Shift+click do the other two (tester, 2026-12-14).
  - Picking gear puts it in the bag by itself: the old piece's spot, else the first free one, else storage. **Place all gear** in the Bag box puts missing pieces back.
  - **Number keys** (user, 2026-11-24): 1 … 9, 0 pick up the list's first ten items onto the cursor (a number column on the left shows which); the next click puts it down, space turns it, Escape puts it back. Search boxes have a ✕ that clears them.
  - **Number boxes** can be emptied while typing (they warn and keep the last number); "," and "." are both the decimal point and a leading one becomes "0.".
  - Drag with the mouse, a pen or a finger (the app's own dragging, not the browser's, so keys work while dragging): the whole item shows under the pointer and where it would land is outlined in the bag; **space turns it while it's held**, Escape puts it back. Drop it on the storage box (beside the bag, as tall as it) to set it aside; dropped outside the Bag box it's removed (user, 2026-10-20). Phones also have a trash can beside the storage (2026-12-28). Items in the storage box have Item details too (their numbers on their own).
  - The starting equipment list puts what's in use first, marked, with a button to take it out.
  - Whose bag the Bag box edits (mine, or the opponent's when it has a build) is chosen in the Bag box itself.
  - Click an item in the bag to select it, click it again to rotate it. A click anywhere else in the Bag box lets go. The bag never moves when an item is selected.
  - **Item box**: hovering (or selecting) an item shows its numbers; its name is the first line, with no title bar over it; with nothing to show, three dots bounce there (Discord suggestion, 2027-01-02); 📌 pins one to compare: side by side, or one above the other where the box is narrow. Two items selected in the bag (Ctrl+click) stand side by side without a pin, the first one picked on the left; more picked that way show two at a time, with arrows over them. Items a box was drawn around, and copies, are a group to move, so nothing opens. An item just put in opens it only where it has a box of its own (arranged boxes) and on phones (Discord suggestions, 2027-01-02). A recipe's Products open on a click. An item with Haste that only works for a while (Celestial Shield's, while Invincible) shows its cooldown with it. On wide screens it opens over the left side, never over the bag or the item list.
  - Keyboard: arrow keys move the selected item, space rotates, delete/backspace removes.
  - **Several selected items** (Ctrl/⌘+click adds or takes one out; Shift+click two corners selects every item in that rectangle of tiles, previewed before the second click, a plain click or Escape cancels; Shift+drag a box, previewed while dragging; user, 2026-12-13) move and turn as one piece (user, 2026-12-12): arrows move the group, space turns it a quarter clockwise round the middle of the selection, and dragging one of them moves the group (space while dragging turns it). A move, turn or drop that would put any of them off the bag or onto an unselected item is refused with a message; nothing moves.
  - **Ctrl+C / Ctrl+D** copies each selected item into the free spot nearest the one it copies, turned the same way (user, 2026-12-12); with no room anywhere, right over it.
  - **Deleting a pet (or skin) spawn** (Delete, Ctrl+X, or dropping it outside the Bag box) moves it to the bottom-right corner of the storage box instead, since the bag always keeps as many as the pets give (user, 2026-12-12).
- **Import from a screenshot** (user, 2026-12-12): "From a screenshot" in the Build box's Import, or pasting a picture on the Build tab, reads a bag from a screenshot, cropped or the whole screen, at any size, all in the browser. It finds the game's bag (and look-alikes such as roguebag, or this simulator's own bag with rarity tiles) and matches every item and gear sprite in all four turns, including items darkened mid-battle. With two bags on screen (a battle, the Current / New Backpack choice) the player picks one; a box drawn round the bag helps when none is found. The items replace the bag's (storage stays; Ctrl+Z undoes it), and the ones it isn't sure of are listed to check. **Pets** (user, 2026-12-28) are read too, from the Arena profile and in-game screens that show them beside the bag: each found pet joins the build with the stars I own, raised to the fewest the screenshot allows (its cost, and the items it put in the bag, such as a Big Spider Egg). Code: `src/engine/screenshot/`.
- **Overlaps and invalid placements highlighted in red.**
- **Item dots shown** on the grid for the selected or hovered item, including which items they touch. Dots outside the bag can be shown faded but must do nothing. Settings choose their shape (circle, square or diamond) and size, and an empty slot is darker inside its dot (a player's post, 2027-01-02).
- **Checks**: a pill in the Bag box counts the build's errors and warnings; a click lists them, and **Fix all** solves what has one answer. Each has an arrow that goes to the box (or the Profile page) it's about and lights it up (Discord suggestion, 2026-12-30).
- **Hero cards** (Profile): the stars are picked right on the card, like a pet's; a click anywhere else on it opens the hero's blessings, skills and links (Discord suggestion, 2027-01-02).
- **The landing page** (Discord suggestion, 2026-12-30): a first visit opens on a page that says what the simulator does, with "Open the simulator", "Take the tour" and "Add my heroes". The simulator's name in the sidebar opens it again.
- **Turning an item** in the bag or the storage keeps what Settings say: a corner (the top-left one unless changed), the tile you click, or its centre. Round the centre, an item whose centre lies between two tiles turns round the tile beside it, always the same one, so four turns bring it back (Discord suggestion, 2027-01-02).
- **Blessings in the Hero box**: one small tile each with its picture, value and rarity colour (Discord suggestion, 2027-01-02). The pictures are `icon` in `data/blessings.yaml`; one about a hero's own skill shows the hero. Phones list them by name. Empty ones are tiles with a "+"; where five don't fit on one line they stand 3 and 2. In the picker, the trash can beside a blessing takes it off, and only a blessing with more to say than its name and value has a text (Discord suggestions, 2027-01-02).
- **Tour of the settings** (Discord suggestion, 2027-01-01): the main choices one at a time, each as a small moving example; a click sets it at once. From the landing page (Choose my settings) and the top of the Settings window. Phones skip the choices that need a mouse.
- **Settings as a code** (same day): Settings › Share settings and layout copies the settings, folded boxes, views and arranged boxes as one line that anyone can paste. It never carries an account or builds.
- **Movement** (same day): menus, the sidebar and messages slide in and out; nothing moves for players who turned animations off in their system.
- **The hero** is picked like everything else in the setup boxes (a player's post, 2027-01-02): a picture that opens a box with every hero by class, the ones not in the Profile locked, and the picked one's stars. The stars are the account's, like on the Profile page (2026-12-29).
- **A skill link's picture** is the skill's own, everywhere (a player's post, 2027-01-02).
- **Stats a build has that the game's Stat Details doesn't list**, such as Staff of Vitality's DMG Reduction, are in the Stats tab and the detailed stats while it has them (a player's post, 2027-01-02).
- **Keyboard shortcuts** can be changed in Settings › Keybinds.
- **Procs in a breakdown**: a status's row counts every time it acted, by itself (Poison's 2 s timer) and set off by items and skills (Belladonna's Tear, Poison Explosion); hovering it or opening the row shows both numbers.
- **Detailed stats** (Battle page): player stats and per-item final stats with the breakdown from §4.3.
- **Battle panel:** choose a mode, adjust max duration, run a battle, see the result summary and event log.
- **Battle animations** (owner, 2026-12-31: "as an optional toggle so I can get a better understanding of a battle"): the **Animations** switch beside Run battle, off by default and remembered with the settings. The same switch is on the Puzzle page, above the battles of a score (Discord suggestion, 2027-01-02). The fight shown in detail then plays under its result, as in the game: both bags with each item's cooldown running down, items popping when they act, the fighters with HP, Block, statuses and the numbers over them (up to four at a time; copies of an item are added up). Lines show who hits whom (blue: mine, red: the opponent's), which item set off another (yellow) and what was sealed (purple). Under them a timeline of both sides' HP to drag, with Stuns and Berserk marked, Play / Pause, a step to the last or next moment something happened, and speeds from 0.1x to 2x. Below it four columns run down in time with the fight (owner, same day: "4 total synchronized running lists", "like those rythym games"): my ATK, my DEF, the opponent's ATK and DEF. Each note crosses the line when it happens, with a tick or a cross for hit or miss; DEF has Block, heals and seals. What comes next is faint above the line, without its hit or miss. Each column's head counts hits, misses and damage, or Block and HP, so far. It replays the battle that was run (`frames` of `runBattle`, one per tick) and never changes it. Monsters show their weapons in place of a bag; heroes without drawings in the fan kit (Bjorn, Erwen) show their portrait. With animations turned off in the system it starts paused. A click on an item shows its numbers at that moment over its fighter: seconds until it acts next (by its own cooldown or set off by another), cooldown with haste, damage of a hit that isn't a crit before what the enemy takes off, accuracy and crit rate (tester, 2027-01-01).
- Save / load builds. Locally (`npm run dev`) they're files in `layouts/` and the account is `profile/profile.yaml`; on the hosted static site they're kept in the browser. Unsaved build changes are kept as a draft, so closing the tab loses nothing (§4.8).

### 8.1 Profile and loadout editor

All account details are entered in the GUI and saved automatically (§4.8). The whole account (profile and every build) can be exported and imported as one `.zip`.

- **Account stats**: HP, ATK and Block as Stat Details shows them, with `K`/`M`/`B` suffixes, typed in on the Battle page and the same in every build. The other stats are calculated (§4.3).
- The **Profile page fits the window** on computers (Discord suggestion, 2026-12-28): a row of heroes per class, everything else beside each other under them.
- **Max Everything** (Profile page): builds act as if I own every hero, pet and skin at max stars, for trying things out.
- **Pets and skins owned**, with their stars (Profile tab).
- **Heroes owned:** all my heroes with their stars (0–9). Used to work out unlocked supply items and available skill links.
- **Active hero:** pick a hero (grouped by class).
  - **Skill links:** only offer slots and skills unlocked by the star rules in §4.6; locked ones are greyed with a lock.
  - **Skins**: stars (0–5★) in the Profile page; the Build page equips up to 2 skin skills and marks their quest done (or forces it on).
- **Blessings (per hero):** for each owned hero, up to 5 (no level to enter). For each: pick the blessing, its rarity, and the **exact value**. Show the valid range (or fixed value) for that rarity and warn if it doesn't match. Class blessings only appear for heroes of that class; unique blessings only for their own hero.
- **Blessings from a screenshot** (Discord suggestion, 2026-12-24): "From screenshot" beside a hero's blessings (Profile and Build tab) reads the game's Dragon's Blessing screen, pasted, dropped or picked, at any size, all in the browser. It finds the five boxes by colour, reads their text by comparing it with the game's fonts (`glyphs.ts`, made by `tools/game-fonts/glyphs.ts`), and matches it with the data (`game_text` where the game words it differently). The percentage above each blessing says how far along its rarity's range the value is (`blessings.roll_percent` in config), so every value is checked; one that doesn't agree is marked "Not sure". The rows read replace the hero's blessings. A screenshot of another hero goes to that hero. Code: `src/engine/screenshot/blessings.ts`, `blessingMatch.ts`.
- **Gear:** one weapon, one shield, two rings, two gloves. Set each piece's rarity and tier. S-rank gear is marked.
- **Pets:** up to 3, each with stars (0–6) and an active toggle. Show the total activation cost against the 5-point budget.
- **Auras**: the stars of the ones I own.
- **Artifacts & Relics**: stars, or "-" for not owned (§4.5).
- **Starting equipment:** its own tab in the Items box.
  - Only shows items unlocked by my heroes' stars and allowed for the active hero's class.
  - Shows a running total like `14 / 16 Supply points`. Pieces that would go over are greyed out, and a bag that is over is an error in the checks.
- **Bag shape:** the full 8×6 bag or the class's x26 / x32 / x38.
- **Enemy:** pick an enemy from `data/enemies.yaml` or enter stats directly (HP, block, damage reduction, attacks, boss flag, starting statuses, resistances/immunities).
- **Battle settings:** mode, max duration, RNG seed, number of Monte Carlo runs.

### 8.2 Item editor

A form for adding or correcting items, gear, and pets without hand-editing YAML: name, rarity, class/hero restrictions, tags, shape and item dots (drawn by clicking cells on a small grid), stats, and effects.

- Shows the item's picture (`data/images/`) next to the grid, so its shape and dots can be copied.
- A **"needs shape" queue** lists every item and gear piece without a shape, so I can work through them in one go.
- For gear weapons, also has fields for the basic attack stats (DMG ratio, cooldown, accuracy, crit rate, hits).
- Ratios can be typed directly or entered as in-game observations (shown number + basic stat); the form shows the resulting ratio range.
- Saves into the database (`data/<category>.yaml`) with `source: observed` or `manual`; a changed wiki value goes into the entry's `corrections`. On the hosted site, edits stay in the browser and override the databases field by field.

## 9. How we work

The original build phases (bag engine, data, stats, UI, combat, combat breadth) are all done. Work now comes from my requests, testers and the Discord suggestions forum.

- Every change goes through a branch and a pull request; checks run on it, and merging to `main` publishes the site.
- Every new behaviour gets a test. `npm test` and `npm run build` pass before anything is called done.
- **A change to a rule, a mode, the save format or the folders updates this file and `docs/combat-mechanics.md` in the same pull request.**

## 10. Verifying against the real game

- Things I've checked in-game become tests in `tests/engine/` and `tests/data/`, with the date I said so.
- When the simulator disagrees with the game, fix the general rule or config, not the individual item.
- Wiki data stays `verified: false` until I confirm it, either by marking it in the GUI or by an in-game observation that matches its ratio.

## 11. Open questions

Answered questions have been folded into the sections above. Still open:

- [x] **Additional damage** (§7.3): is it multiplied by Final DMG increases? Yes (official notes 1.34.0).
- [x] **All DMG** adds to the type bonuses (raid recordings of two builds, 2026-12-26: Burn DMG and Attack DMG).
- [ ] **Hit spacing** (§7.1): measured on Primal Flame (0.02 s), Thunder Dragon (0.06 s) and Meow Missile (0.2 s). **Cast times**: only for the items in a recording.
- [ ] **Hats on a spell that attacks**: how far apart its repeats come (now the hit queue; 0.2 s was measured on Instant Freeze only).
- [ ] **Thunder Dragon** attacked about 0.3 s into one recorded fight, before any staff, and not in the next one. Not built.
- [ ] **Berserk in a chapter fight against a player**: 20 s in like other chapter fights, or 15 s like the Arena? (Now 20 s.)
- [ ] **Berserk in the Gauntlet**: 10 s into its 60 s (built), or when the clock shows 10?
- [ ] **Raid boss** (Sealed Manticore): the text of its two traits, and whether raids have Berserk.
- [ ] **Scaling between chapter cycles**: is there a cap?
- [ ] **Wiki "%" damage bonuses that are really flat** (Maestro's "+60%" was +0.6x ATK). Check other items as they come up.
- [ ] **Values to observe in-game** (`x` on the wiki): see `docs/wiki-data/REVIEW.md`.
- [ ] [LATER] Gold per stage (chapter planner).
