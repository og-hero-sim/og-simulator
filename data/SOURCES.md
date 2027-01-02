# Data sources

Log of everything taken from the wiki or other websites: date, URL, what was extracted, and which data files changed.

## 2026-10-15 — wiki-data docs converted to YAML (no web fetch)

No website was contacted. `tools/wiki-to-yaml/convert.ts` converted the markdown in `docs/wiki-data/`, which was transcribed from the wiki on 2026-10-15. Every generated entry has `source: wiki`, its page URL, and `verified: false`.

| Wiki page | Extracted | Data files |
|---|---|---|
| https://overgearedhero.fandom.com/wiki/Items | 222 items (28 universal, 58 warrior, 66 ranger, 64 wizard, 6 pet-spawned): rarity, tags, stats, effect text, footprint, value, merges into, made from, hero-exclusive marks | `data/items/wiki/*.yaml` |
| https://overgearedhero.fandom.com/wiki/Gear | 38 gear pieces (slot, S-rank, bonus stat, skill, gear effect, effects by rarity); 6 auras | `data/gear/wiki/gear.yaml`, `data/auras/wiki/auras.yaml` |
| https://overgearedhero.fandom.com/wiki/Heroes and the 23 hero pages | 23 heroes: class, rarity, base Supply Ability, skills, skill links, exclusive items, supplies by star, skins | `data/heroes/wiki/*.yaml` |
| https://overgearedhero.fandom.com/wiki/Dragon's_Blessing | 13 common, 9 class, 40 unique blessings with values per rarity; slots by level | `data/blessings/wiki/*.yaml`, `data/config.yaml` (`blessings.slots_by_level`) |
| https://overgearedhero.fandom.com/wiki/Pets | 28 pets: rarity, activation cost, active skill, star effects | `data/pets/wiki/pets.yaml` |
| https://overgearedhero.fandom.com/wiki/Stats_and_Effects | 13 statuses (7 buffs, 6 debuffs), wiki numbers kept as written; 70 enemy traits | `data/statuses/wiki/statuses.yaml`, `data/enemy_traits/wiki/enemy_traits.yaml` |

My corrections (`docs/wiki-data/corrections.md`, the "Simulator" notes in statuses.md, and SPEC §5.3) went into `data/*/manual/` with `source: observed` or `manual`. They aren't from the web.

## 2026-10-16 — wiki pages read in the in-app browser (WebFetch is blocked with HTTP 402)

| Wiki page | Extracted | Data files |
|---|---|---|
| https://overgearedhero.fandom.com/wiki/Stats_and_Effects | Read only, to check Burn: "On Attacked, 50% chance to take 0.01x ATK DMG per Burn stack" (matches our copy; 0.1x stays per corrections). Nothing new on status crits. | none |
| https://overgearedhero.fandom.com/wiki/Gear | Read only: Primal Flame / Archwizard's Ring text matches our copy (Primal Flame bonus stat "Crit Rate +12.5%"). Later: the 38 gear icon file names (Gear-Icon-*.png, 24×24, 7.5 KB total). | none yet |
| https://overgearedhero.fandom.com/wiki/Items | The 222 item sprite file names and sizes (pixel art, 9–41 px wide, 44.9 KB total, largest 484 bytes). Not downloaded yet. | none yet |

## 2026-10-16 — item sprites and gear icons downloaded (user approved)

`tools/fetch-icons.ts` downloaded the original PNGs from `https://static.wikia.nocookie.net/backpack-arena/images/…/revision/latest?format=original` (the plain URL serves WebP). 259 files, 128.5 KB.

| Source | Extracted | Data files |
|---|---|---|
| https://overgearedhero.fandom.com/wiki/Items (sprite in each item row) | 221 item sprites, native pixel size kept | `data/images/items/<id>.png`, `data/items/manual/images.yaml` (`image`, `image_size`, `source: wiki`, `verified: false`) |
| https://overgearedhero.fandom.com/wiki/Gear (Gear-Icon-*.png) | 38 gear icons, 24×24 (the wiki has no in-bag gear sprites) | `data/images/gear/<id>.png`, `data/gear/manual/images.yaml` |

Not matched: the wiki's "Transformation Magic: Deluge" (our data: "Transformation Magic: Heavy Rain" — same item?). No sprite on the wiki: Lithinum, Lithinum Greatshield, Erwen's Bow, Big Spike, Steel Spike, Greatdog, Fire Spirit, Wind Spirit, Spirit Stone.
Misspelled wiki file names (item names are right; files kept as named): Spell_Theif, Hat_Theif, Mithril_Ignot, Crow_at (Crow Hat), Fusion_Magic-_LIghtning_Storm, Intermediate_Magic-_Magic_Missle, Meow_Missle, Giant_Spike_Club, Stone (Rock), Pile_of_Coins (Pile of Gold).

## 2026-10-16 — in-bag gear sprites and the missing item sprites

Found with the wiki API (`https://overgearedhero.fandom.com/api.php?action=query&list=allimages`), downloaded with `tools/fetch-icons.ts --list` (48 files, 22.9 KB, original PNGs).

| Files | Extracted | Data files |
|---|---|---|
| Gear-Ingame-*.png (38) | The in-bag gear sprites (e.g. Primal Flame 13×45, Celestial Shield 13×29); they replace the 24×24 Gear-Icon menu icons | `data/images/gear/<id>.png`, `data/gear/manual/images.yaml` |
| Fire_Spirit, Wind_Spirit, Spirit_Stone, Erwen's_Bow, Lithinum, Lithinum_Greatshield, Big_Spike, Steel_Spike, Greatdog (.png) | Sprites for the 9 items from corrections.md | `data/images/items/<id>.png`, `data/items/manual/images.yaml` |
| Transformation_Magic-_Deluge.png | Used for Transformation Magic: Heavy Rain (user confirmed the wiki's "Deluge" is Heavy Rain) | same |

Every item (231) and gear piece (38) now has a sprite.

## 2026-10-16 — small gear icons downloaded again

The 38 Gear-Icon-*.png menu icons (24×24, 19 KB, original PNGs), now kept separately from the in-bag sprites and shown next to gear names in lists: `data/images/gear_icons/<id>.png`, `data/gear/manual/icons.yaml` (`icon`, `source: wiki`, `verified: false`).

## 2026-10-16 — Items and Gear pages re-checked against the data

Fetched with the wiki API (`https://overgearedhero.fandom.com/api.php?action=parse&page=Items` and `page=Gear`, page HTML only) and searched with `action=query&list=search` for the 10 items in corrections.md. Parsed every table row and compared it field by field with `data/items/wiki/*.yaml` and `data/gear/wiki/*.yaml`.

| Page | Extracted | Result |
|---|---|---|
| Items (222 rows: Universal 28, Warrior 58, Ranger 66, Wizard 64, Pet 6) | Name, grade, every tag, Attack DMG ratio, cooldown, accuracy, value, footprint with dots, effect text, merge recipes, components | Rarity, tags, ratio, cooldown, accuracy, value and footprint match for all 222. Differences are text only: icons the wiki shows without a word (e.g. "Gain 10 {Focus}"), 7 flavour lines we left empty (Training Sword, Club, Training Bow, Pile of Gold, Fire Bolt, Fireball, Energy Bolt), and the corrections in `data/items/manual/` |
| Gear (38 rows) | Bonus stat, skill, gear effect, effect by grade, the grade/tier table | All match. The page says nothing about how the bonus stat grows with tier |
| Search for the 10 corrections.md items | Which pages mention them | Only hero pages (Erwen, Bjorn, Barbarian …), no item rows |

Correction (same day): the recipe icons named **Stone**, **Pile of Coins** and **Mithril Ignot** are image-file names for Rock, Pile of Gold and Mithril Ingot, which are all on the page and in the data. Mithril Ingot's effect: per [dot] **Armor**, as on the wiki (user confirmed 2026-10-17), structured in `data/items/manual/corrections.yaml`.

## 2026-10-17 — hero skins (all 23 hero pages)

Read in the browser (the wiki refuses plain fetches): `https://overgearedhero.fandom.com/wiki/<Hero>` for all 23 heroes, the **Skins** section only (skin name, grade, how it's obtained, ownership effect, skin skill quest / reward / skill by grade, "Available").

| Hero page | Skin | Extracted |
|---|---|---|
| Bjorn | Little Valcan Bjorn (Epic) | Behela!!: shop rates only (Red Dust +15%, Anvil −15%; +5/5/5/5/15% by grade). Available: Bjorn |
| Rebecca | Red Sun Rebecca (Legendary) | Change of Sides: Start of Battle, all Legendary [Sword] attack 1 time each, repeated for each Legendary [Sword]; +1/1/1/1/1 attacks by grade. Available: Warrior |
| Erwen | Romantic Date Erwen (Epic) | Gift for Uncle: shop rates only (Hawk's Claw +15%, Venomous Insect −15%). Available: Ranger |
| Venom | Missha Karlstein (Legendary) | Glacial Beast Skadia: on inflicting 30 Poison or on [Sword] hit, 5 Freeze for 3 s (+1 per grade); Poison Crit Rate and Crit DMG +0.5% per enemy Freeze stack. Available: Ranger |
| Lua | Summer Vacation Lua (Legendary) | Focus anywhere!: on [Bow] hit 25% chance, Beach Ball = 50% of Attack DMG; hit enemies take +5% Weapon Crit DMG (+5/5/5/5/5% by grade). **Available: Erwen** (as written) |
| Cecilia | Arua Raven (Legendary) | Sunspot Sphere: cast after 20 s, damage grows with debuff stacks it removes; Final DMG +50/50/50/100/150% by grade. **No base numbers on the page** |
| Feline Mage | Cool Splash Meow Mage (Legendary) | YOLO Wizard: coins only (+3, then +2/2/3/2/3). Available: All Heroes |
| Rose, Darkan, Talin, Trixie | Summer | "Not obtainable; appears as an enemy", no skill |
| Kai, Spearman, Barbarian, Fighter, Raven, Acrobat, Sniper, Archer, Spark, Fire Mage, Ice Mage, Mage | — | No skins on the page |

Unclear or possibly wrong: Lua's skin says "Available: Erwen"; Cecilia's skin is named "Arua Raven" (spelled as on the wiki); Sunspot Sphere has no damage numbers; Bjorn's quest spells "Lithinum Greatshield" as the wiki does.

Data changed: `data/skins/manual/wiki_skins.yaml` (new, `source: wiki`, `verified: false`). The upcoming skins (Raven, Apostle of Death; Eternal Red Moon Rose with the Blood Moon Familiar; Dream Eater Trixie) come from the user's screenshots: `data/skins/manual/upcoming.yaml`, `data/items/manual/skin_spawn.yaml` (`source: observed`).

User answers (2026-10-17): Lua's skin is Lua only (the wiki's "Available: Erwen" is wrong; `available` changed to Lua). "Arua Raven" is correct: Cecilia's skin is a collab with the manhwa Rafdonia.

## 2026-10-17 — values and numbers from the user (in game, 5.53M HP / 1.65M ATK)

No web fetch. Item values the wiki showed as ?: Fairy Dragon 17, Red Rose Rapier 13, Red Rose 6, Knight's Order Banner 7, Shadow Hunter 32, Spider Fang 4, Black Feather 7, Adrenaline 4, Millennium Dragon 15, Meow Missile 12; every pet-spawned item 0 (`data/items/manual/values_2026-10-17.yaml`). Longsword was already 8. Hero's Longsword (Kai exclusive on the wiki) is still unknown: the user didn't recognise it. Arua Raven's Sunspot Sphere deals 49.64M (30x ATK), then 74.47 / 99.29 / 124.1 / 173.7 / 248.2M at 1★–5★ (`data/skins/manual/wiki_skins.yaml`); the bonus per removed debuff is still unknown. Deep Impact: +165.4K (0.1x ATK) per Burn, as already entered. Gigantization's blessing raises the All DMG at the cap and keeps the HP needed for it (`data/blessings/manual/skill_mods.yaml`). The item readings in `docs/item-readings.md` were checked against the user's screenshots and their warnings removed; True Sight's +80% Crit DMG now lasts once 40 Focus is reached.

User correction (2026-10-18): Flora 2★ + two legendary Forest Keeper's Gloves show 70% Debuff Resist in game, so Flora gives +30% at every star level (`data/pets/manual/battle_effects.yaml`; it was +60% at 2★).

## 2026-10-19 — looking for training and gear-level stats (for calculating HP / ATK / Block)

Read in the browser: `https://overgearedhero.fandom.com/wiki/Special:AllPages`, the wiki search for "training" and "level", `https://overgearedhero.fandom.com/wiki/Gear`, `https://overgearedhero.fandom.com/wiki/Pet_Food`, `https://overgearedhero.fandom.com/wiki/Stats_and_Effects`, `https://overgearedhero.fandom.com/wiki/Gameplay_Overview`.

| Page | What's there |
|---|---|
| All pages / search "training" | No page about training or training levels. "Training" only appears in item names (Training Sword, Training Bow) and Sniper's skill text. |
| Gear | Gear Enhancement: Enhancement Stones raise a **gear slot's** level; Gear Blueprints are needed after every 10 levels; swapping gear keeps the slot's level. A cost table per 10 levels (1–10: 90 / 0 … 91–100: 5,150 / 10,000; total 22,835 / 17,670; the column headers didn't come through, presumably stones / blueprints). **No stats per level.** Gear upgrading costs per grade (Common → Mythic +4). |
| Pet Food | Pet levels raise HP and ATK. One table (tabs for Legendary / Epic / Rare; only the first tab's numbers came through, so which rarity is unclear): level 1 = 150 HP / 30 ATK, then +30 / +6 a level to 5, +60 / +12 to 10, +90 / +18 to 15, +180 / +36 to 20 (1,920 HP / 384 ATK). Levels 21–80 are empty ("-"). |
| Stats and Effects, Gameplay Overview | What HP, ATK and Block do; no base values or formula for them, and nothing about "Power". |

Unclear: the Pet Food numbers are tiny next to in-game HP (millions), so a pet's level stats are likely a small flat part, or the table is out of date; which rarity the table is for isn't shown.

Nothing was extracted into the data: no data files changed. Not enough to calculate HP / ATK / Block or Power, so they stay typed in (SPEC §4.8); flagged to the user.

## 2026-10-20 — looking for a combat power (CP) formula

Read in the browser: the wiki search for "combat power" (`https://overgearedhero.fandom.com/wiki/Special:Search?query=combat+power&fulltext=1`) and `https://overgearedhero.fandom.com/wiki/Arena`.

What's there: the Arena page says opponents' combat power is shown for the backpack they took into the Arena, and that viewing an opponent can show hero, gear, combat power, blessings, pets, chapter and tower progress. It also says an Arena backpack is made from the chosen hero, pets, gear and supplies plus items bought with a limited amount of gold (the Arena shop can have special shop and merged items), and doesn't update when the account gets stronger. **No formula for combat power** anywhere; the search found nothing else about it.

Nothing was extracted into the data: no data files changed. CP isn't shown (user: only with an exact formula).

## 2026-11-06 — Combat Training tables (from the user, not the web)

Not a web fetch: two CSV files the user attached, `combat-training-ranks.csv` (121 rank levels) and `combat-training-levels.csv` (tiers 0–1200). Converted with `tools/training-csv/convert.py` into **`data/training.yaml`** (`source: observed`, `verified: true`, since the user supplied it).

What was taken: the rank types in order with their numbers (Apprentice 1–3, Adventurer 1–5, Elite 1–10, Master 1–15, Warrior 1–20, GMaster 1–27, Hero 1–41); per rank level its MaxHp / Attack / Defence; per tier its MaxHp / Attack / Defence. Checks passed: every row's delta columns match the totals, and rank level × 10 = the three-track tier, × 30 = the road progress. Gold costs and level bounds were left out (not needed for stats).

Unclear, flagged to the user: the CSV's rank names are internal (`GMaster`; no "Champion", which the user wrote); "Defence" is read as Initial Block; and the reading "stat = rank bonus + that stat's track at 10 × rank level + its upgrades" isn't confirmed by an in-game number yet.

Also from the user (2026-11-06, in chat): Venomous Spider 2★ "Base Cooldown decreases by 2s" is the cooldown of the hatched spiders, small and big → `data/pets/manual/spawns.yaml` (`spawn_cooldown_delta`). Widow Spider's dots stay below.

## 2026-11-06 — more from the user (not the web)

No web fetch. From the user in chat:
- **Flame Staff** base cooldown is 2.6s in game (wiki 2.1) → `data/items/manual/observed_2026-11-06.yaml`.
- **Unique blessings** have only the wiki's value per rarity: the value can't be typed in any more (UI), it follows the rarity.
- **Blood Moon Familiar** sprite: redrawn by hand from the user's in-game screenshot (15×14, no background, colours sampled from the screenshot) by `tools/sprites/blood_moon_familiar.py` → `data/images/items/blood_moon_familiar.png`, named in `data/items/manual/skin_spawn.yaml`. Its shape `#` is still the earlier guess.

## 2026-11-07 — wiki and corrections merged into one database per category

No web fetch. The `data/<category>/wiki/` files (from docs/wiki-data) and `data/<category>/manual/` corrections were merged into `data/<category>.yaml` with the loader's own rules (corrections win). Checked: all 541 entries load identically to before. Each entry keeps its provenance (`source: wiki`, URL, `verified`); every value a correction changed has a `corrections` record with the wiki's value (158 in all). Renamed entries keep their old id in `old_ids` (Transformation Magic: Deluge → Heavy Rain; two blessings). The old files' comments are in `docs/data-history.md`.

## 2026-12-12 — official fan kit images and their usage rules

Downloaded by the user from the official fan kit Drive folder `https://drive.google.com/drive/folders/1OLMN2pthBWoV1nPhiGF7UxosAlvDFBHc` into **`data/assets/`** (3,675 PNGs, about 28 MB): 01_Character (class/job icons, monsters, skins), 02_Pet (28 pets in 4 sizes plus animation frames), 03_Item (Warrior, Ranger, Wizard, Neutral, Monster, PetEffect), 04_Fish, 05_Emoticon, 06_Title (splash art), 07_UI (backgrounds, icons, enemy icons, backpack grid, logos). `07_UI/Artifact` and `06_Title/TitleSplash02` were empty in the download, so they aren't in git. Files are as downloaded; nothing renamed. Not wired into the UI yet.

Rules read (Drive connector) from the kit's "Fan Kit User Guide (2026.08.18 Update)", `https://docs.google.com/document/d/1BW45cSiedbb-IzgzyjLX7thsz4a4w8sJ-dSJrCk7kyg/edit`: fan content can be shared freely if non-commercial (no ads, no selling); public fan content must show "© 5minlab Corp. All rights reserved."; nothing may suggest 5minlab made or sponsors it, and logo look-alikes and "related domains" are banned; no cheats, bots, exploits, account trading or merch; 5minlab can revoke the license at any time. Unclear: "related domains" isn't defined.

No game data files changed. The credit line was added to the site footer and the README.

## 2026-12-12 — Bjorn and Erwen portraits (wiki)
- URL: https://overgearedhero.fandom.com/wiki/Heroes (images Hero-Icon-Bjorn.png, Hero-Icon-Erwen.png on static.wikia.nocookie.net; served as WebP, converted to PNG, 34×34 like the fan kit portraits)
- Extracted: the two hero portrait pictures only; no names, numbers or rules.
- Why: the official fan kit has portraits for every hero except these two.
- Files changed: data/images/heroes/bjorn.png, data/images/heroes/erwen.png, data/heroes.yaml (`icon:` on bjorn and erwen, marked source: wiki, verified: false).

## 2026-12-12 — roguebag.com double-up layout (UX reference only)

Looked at `https://roguebag.com/en/placement/new` (a similar fan site) for how it presents playing two classes at once. Extracted only UI wording: a "Class · Size · Theme" section with Warrior / Ranger / Wizard buttons and a **"Double Up(2 classes)"** control beside them; bag sizes 26 / 32 / 38 / 48 slots. The builder itself didn't load in the fetch, so how the second class is picked wasn't visible. No game data was taken and no data files changed. The double-up rules (items of both classes, both heroes' blessings, skills and links) are the user's (2026-12-12); the unknown ones are guesses in `data/config.yaml` `dual_hero` until confirmed.

## 2026-12-12 — skin pictures (wiki)
- URLs: hero pages on https://overgearedhero.fandom.com/wiki/ (Bjorn, Cecilia, Erwen, Venom, Rebecca), "Skins" section idle pictures on static.wikia.nocookie.net (Hero_Skin-Idle-Little_Valcan_Bjorn.png, Hero_Skin-Idle-Arua_Raven.png, Hero_Skin-Idle-Erwen.png, Hero_Skin-Idle-Missha_Karlstein.png, Hero_Skin-Summer-Rebecca.png), downloaded as original PNG.
- Extracted: the five skin pictures only; the skin names next to them (Little Valcan Bjorn, Arua Raven, Romantic Date Erwen, Missha Karlstein, Red Sun Rebecca) were used only to match them to our entries.
- Unclear: Rebecca's picture is filed as "Summer-Rebecca" but the page captions it Red Sun Rebecca. Raven, Apostle of Death; Eternal Red Moon Rose; and Dream Eater Trixie have no picture on the wiki (no Skins section on Raven's page; Rose's and Trixie's pages only show their enemy summer skins).
- Files changed: data/images/skins/*.png (5), data/skins.yaml (`icon:` on those five, marked source: wiki, verified: false).

## 2026-12-12 — search for the 3 missing skin pictures (nothing found)
- Looked for pictures of Raven, Apostle of Death; Eternal Red Moon Rose; Dream Eater Trixie.
- URLs: https://overgearedhero.fandom.com (file list `Hero_Skin*` and file search for Raven / Rose / Trixie / Halloween: only the summer skins and Arua Raven); https://overgearedhero.com/en/notice/update-notice-version-1-41-0/ and https://overgearedhero.com/en/notice/update-notice-version-1-42-0/ (text only, no pictures); https://overgeared-hero-hub.com (base hero portraits only); https://play.google.com/store/apps/eventdetails/4828399607845066313 ("Halloween Skins Are Here!", expired, 404); official fan kit in data/assets (summer skins only).
- Extracted: nothing saved. Names in the 1.41.0 notice match our data.
- Files changed: none besides this log.

## 2026-12-12 — turned potion sprites from the owner's in-game screenshots (not the web)
- Source: 8 in-game screenshots the owner sent (pre-battle bag with each potion at 0°, 90°, 180°, 270°). The game redraws a turned potion so the liquid falls down, so it isn't the upright sprite rotated.
- Extracted at art size (1 px per game pixel) for Chilling Potion, HP Potion, Large HP Potion and Lavafield Flask, turns 90 / 180 / 270. The upright copies cut the same way match our existing sprites pixel for pixel in shape.
- Then Berserk Potion from 4 more screenshots (its face stays upright when turned), and the ranger potions from 4 more: Clone Potion is redrawn; Focus Potion and Poison Potion are drawn simply rotated, so they get no turned sprites.
- Files changed: data/images/items/turned/*.png (18 files), data/items.yaml (`turned_images` on those 6 items).

## 2026-12-12 — stat, effect and enemy trait icons (wiki Stats and Effects)
- URL: https://overgearedhero.fandom.com/wiki/Stats_and_Effects (read in the device's browser; the cloud container can't reach the wiki).
- Extracted: the 80 small icons on the page (original PNGs, 10×10, 12×12 or 10×9 px), named after the wiki's file names (`<Name>-Description.png` → `<name>.png`). No numbers or rules were taken.
- Unclear on the wiki: two different files (Block_Triggered_Effect and DMG_Increase_While_Block) are both titled "Block Damage Increase"; we use the first. "Freeze-Stack Vulnerability" reads "Whenever hit by , takes extra DMG" (a word is missing, probably an icon). The Swift icon's file is named Haste. The wiki's "Burn Counterattack" uses a file named just Counterattack. 19 of our 70 enemy traits have no icon on the page (Critical Hit, High Accuracy, Multi-Hit Attacks, Accelerating Attacks, Fast at High HP, Block Gain, Block Damage, Continuous Cleanse, Debuff Resistance & Cleanse, Poison/Burn/Freeze/Stun Attacks, Weapon Attack Vulnerability, Spike Counterattack, Low-HP Punish, Low-HP Critical Hit, Block Counterattack, Short Time Limit).
- Files changed: data/images/stats/*.png (80 files), data/enemy_traits.yaml (`icon:` on the 51 traits whose name matches a wiki title exactly).

## 2026-12-12 — wiki Chapter Challenge page (for the monster bot's rules)
- URL: https://overgearedhero.fandom.com/wiki/Chapter_Challenge (read in the device's browser).
- Extracted: the layout of chapters 1-25 (bosses and elites per chapter), boss rush chapters (wiki: 6, 10, 15, 20, 25), gauntlet chapters (wiki: 9, 13, 18, 23), "chapters 10-150 repeat every 25, 151-225 are unique", and the power numbers (used only to look at the trend; owner: not facts).
- Unclear: the wiki's boss rush list starts at chapter 6, not 5 (owner thinks that's right); 151-225 "unique" vs the owner's "a new 25-chapter cycle of new monsters". No clean power formula fits (roughly ×1.15-1.2 per chapter late on). The page already uses the patch-note monster names (Goblin Gang, Reaper Mantis …).
- Files changed: none in data/. bot/config.yaml uses the owner's rules (boss rush 6 and every 5th from 10, cycles 10-150 and 151-225) and names the wiki's gauntlet list only in a comment, marked [UNVERIFIED]; the bot learns gauntlets from players' tick box.

## 2026-12-13 — S weapon keyword popups (no web data)
- Tried https://overgearedhero.fandom.com/wiki/Gear and https://overgearedhero.fandom.com/wiki/Stats_and_Effects from the cloud container (failed, client error; the device's browser was offline) and read the front page of https://overgeared-hero-hub.com (no keyword definitions). Nothing was taken from the web.
- Everything came from the owner's 7 in-game screenshots: the Wish, Scream and Charge keyword popups, and the Meteor Hammer, Deathrattle, Omnicleaver and Thunderbolt Spike skill names and text (Armageddon, Echoing Pain, World Split, Raining Lightning). Meteor DMG 37.60M beside a 1.2x basic attack of 9.02M = 5.0x ATK (wiki: 1.2x).
- Files changed: data/statuses.yaml (wish, scream, charge descriptions, old text in `corrections`), data/gear.yaml (those 4 weapons' skill names and text, Meteor Hammer ratio, `corrections`).

## 2026-12-24 — official update notices and wiki (Ice Mage's unique blessing)
- URL: https://overgearedhero.com/en/notice/update-notice-version-1-46-0/ (official site).
- Extracted: "The effect of the [Ice Mage]-exclusive [Dragon's Blessing] is changed. Before: Chance to not consume [Freeze] increased by 25% / 50% (Legendary / Mythic). After: Snowman DMG increased by 25% / 50% (Legendary / Mythic)." The mythic +50% matches the owner's in-game screenshot.
- Unclear: "Snowman" means only the item Mr. Snowman (confirmed by the owner). The notice also adds a [Mr. Chubby Snowman] through a skin of Cecilia, which isn't in our data. It says nothing about Ice Mage's skill Snowball Fight itself.
- Also read, nothing taken: the notices for versions 1.42.0 to 1.45.0 (nothing on Ice Mage), https://overgearedhero.fandom.com/wiki/Ice_Mage (last edited 2026-09-18, still the old blessing) and the wiki's search for "snowman".
- Files changed: data/blessings.yaml (ice_mage_snowball_fight, old text in `corrections`), data/stats.yaml (snowman_dmg_increase).
- Same day, no web data: the owner had the blessings renamed to what the game writes in their screenshots (Healing Power Enhance: Healing Effect, [X] Weapon DMG: [X] DMG, [Rock] & [Trap] Weapon DMG: [Stone], [Trap] DMG). The wiki's names are in `corrections`.

## 2026-12-24: Japanese wiki and official patch notes compared with our data (nothing changed)
- URLs: https://overgearedhero.wasuku.jp/ (all 406 pages in its sitemap); https://overgearedhero.com/en/notice/ (all 30 English notices, 0.29.0 to 1.46.0); https://overgearedhero.fandom.com/wiki/ Items, Gear, Pets, Heroes, Stats_and_Effects, Dragon's_Blessing, Clan, Enemies (through the wiki's API).
- Extracted: item stats, values, rarities and recipes; gear, hero, pet, blessing, skin and artifact text; boss traits per chapter; combat rules; official balance changes.
- Unclear or conflicting: rarity labels on the Japanese wiki disagree with in-game supply costs; its Burn amounts include a +50% Burn Inflict bonus; it says raids last 30 s (in game 15 s).
- Files changed: none.

## 2026-12-24: official patch notes added to the data
- URLs: https://overgearedhero.com/en/notice/update-notice-version-1-31-0/ to 1-46-0 (the 30 English notices, listed in https://overgearedhero.com/sitemap.xml).
- Extracted and changed: Tracker's Bow Crit Rate per Focus 0.25% to 0.5% (1.32.0); Echoing Pain also when the time limit kills (1.33.0); additional damage is multiplied by Final DMG, now confirmed (1.34.0); Nature's Ring mythic 2x to 2.5x (1.35.0); order of effects on lethal DMG (1.39.0); Elderwood Bow skill text (1.40.0); Sunspot Sphere 20s to 15s, no round 4 limit for Focus anywhere! and Change of Sides (1.41.0); Flowing Blade mythic Crit Rate to Crit DMG (1.45.0); 6 Christmas skins, Banshee's Hairpin, Echoing Pain last and once (1.46.0).
- From the Japanese wiki (https://overgearedhero.wasuku.jp/): only Banshee's Hairpin's main stat, All DMG Reduction.
- Conflicted with the owner's earlier values, so asked first; all four now follow the notes (see the Christmas skins entry): Supply Ability with two heroes (1.42.0 says the average), Raven's dodge after the other saves (1.39.0), Focus anywhere! for every Ranger (1.37.0), Spine of Hatred for every item (1.44.0).
- Unclear: the notes call it "Shard of the Shattered Sky" (1.43.0), ours is "Shattered Skyshard"; "Divine Protection" (1.45.0), ours is "Divine Grace". Names left as they are.
- Files changed: data/items.yaml, data/gear.yaml, data/skins.yaml, data/config.yaml, docs/wiki-data/artifacts.md.

## 2026-12-24 — default starting equipment (the owner's in-game screenshots, not the web)
- Source: 3 in-game screenshots from the owner, the starting equipment tab of a Ranger, a Warrior and a Wizard, with every item grouped by Supply cost (2 and 3 visible, 4 and up cut off). Icons matched against our item pictures.
- Defaults (shown unlocked, no hero unlocks them): Buckler, HP Potion, Friendly Dog, Leather Armor (any class); Training Sword, Smithing Stone (Warrior); Training Bow, Monocle (Ranger); Training Staff, Beginner Magic: Energy Bolt (Wizard).
- Not on the screens, so not defaults: Rock, Snow Powder, Junk, Shop VIP Card.
- Costs: Common 2 and Uncommon 3 as shown. Rare 4 from the totals: the Ranger's Arbalest, Pile of Gold, Fairy Dust, Target and HP Potion make 15.
- Rule: class-free items unlocked by a hero of another class can be brought (Golden Pig and Leather Helmet from Fighter, Spear from Spearman, on the Ranger and Wizard screens). The wiki's Heroes page says same class only; the screens win.
- Unclear: Intermediate Magic: Ignite (Fire Mage 5★, Uncommon on the wiki) isn't visible in the Wizard's cost 3 group. (Solved 2027-01-01: it's Rare, cost 4.)
- Web pages opened the same day: https://overgearedhero.fandom.com/wiki/Items, /Heroes, /Gameplay_Overview, /Gear, /Shop, /Inventory, /Quests, /Contribution_Tasks, /Warrior, /Ranger, /Wizard; https://overgeared-hero-hub.com; https://minimetaguides.com; https://loadoutgg.com (refused); https://overgearedhero.wasuku.jp. Nothing was taken from them. The last one is a translation, and the owner doesn't want its names used.
- Files changed: data/items.yaml (`default_supply` on those ten items), data/config.yaml (comments).

## 2026-12-24: Christmas skins and Banshee's Hairpin (the owner's in-game screenshots, not the web)
- Source: 12 in-game screenshots from the owner (every star level of Holy Night Wolf Darkan and Cozy Reindeer Cecilia, Mr. Chubby Snowman, Banshee's Hairpin, the stats page at 8.76M ATK) and answers in chat: Bleed delays a hit by 3 seconds and stacks like Seiren's; Mr. Chubby Snowman is 2x2 with a slot diagonally above each top tile; Echo is extra Scream for that battle.
- Worked out, not shown: Mr. Chubby Snowman's 3x ATK and 2x ATK per 25 Freeze, from 27.61M and 18.41M at 8.76M ATK (the owner: the small bonus on top doesn't matter).
- The owner's answers to the conflicts with the official notes (2026-12-24): two heroes' Supply Ability is the average, rounded up (can't be tested, so a warning says so); Raven's dodge comes after Celestial Shield (heard, not seen); Focus anywhere! works for any Ranger; Spine of Hatred 4★ counts for every item that triggers Spike (new in-game text on the owner's screenshot). "Shattered Skyshard" is the right name.
- 8 more screenshots (2026-12-24): Spider Fang (7s and 85%, the wiki had 1.9s and 55%), Bola Launcher (value 17, was 18), Millennium Dragon (new line: 0.1x ATK DMG per 5 Burn or Freeze removed), Plate Helmet (value 3, was 4; Leather Helmet + Anvil, was Big Spike), and the pictures of Little Santa Barbarian, Holy Night Visitor Acrobat and Christmas Eve Ice Mage.
- The owner's words (2026-12-24): starting equipment costing 4 or more is all earned; an Anvil isn't used up in any recipe except Massive Hammer.
- The owner's later answers (2026-12-24): Millennium Dragon's extra damage is a separate hit; every attempted heal removes Holy Night Wolf Darkan's Bleed, also the part above the 30% limit; Blood Moon Familiar has 0% Crit Rate (the 50% on the screen was the account's own Mythic Primal Flame).
- 3 more screenshots (2026-12-24): the pictures of Cozy Reindeer Cecilia, Merry Holiday Talin and Holy Night Wolf Darkan. The info box covered the tip of Cecilia's star and the lower part of Darkan's sword; both are redrawn from the visible part.
- 3 more screenshots (2026-12-24): Wooden Shield's Mythic line (15% less DMG taken for 12s below 30% HP; the wiki had Infernal Shield's line), Infernal Shield (matches), Ring of Chaotic Spikes (Rare "Gain 3 Spike"; Mythic one more activation, the wiki had 2). The owner, 2026-12-25: the ring's Mythic line counts for any Spike activation, also the passive damage when hit, so any time the enemy takes Spike damage. The extra activation can't set off another, and when Spiral Spear's Mythic makes a Spike crit deal DMG twice, both hits get the chance (confirmed by the owner). Two rings add up to 100% (confirmed in game by the owner with a player who has them, 2026-12-25).
- The owner (2026-12-24): the name is Divine Protection, not Divine Grace. The id in the data stays divine_grace, so saves and codes keep working.
- Merry Holiday Talin left as economy only, as the owner asked.
- Looked for pictures on https://overgearedhero.fandom.com/ (its file list): no Christmas pictures there. Nothing was taken.
- Files changed: data/skins.yaml, data/items.yaml, data/gear.yaml, data/statuses.yaml, data/stats.yaml, data/heroes.yaml, data/config.yaml, data/images/.

## 2026-12-25 — two raid recordings from the owner (no web fetch)

- Read from stills of two raids (Sealed Manticore, the same Burn build), their Stat Details while paused and the breakdown pages: Archwizard's Ring's Burn Crit Rate and Burn Crit DMG, 3 Burn per Gloves of Plague activation with Burn Inflict +50%, 40 boss attacks (20 and 21 evaded), the share of max HP per hit, each wing working twice, a Powerful Attack taking the place of the claw's next attack, and the heart's 10% attack before its 7 hits of 2%. Acrobat's Agile Movement: All DMG Increase showed +10% or +20% and never more, which fits one new +10% a second. Winged Boots: 1 Swift for a burst of 4 misses.
- Replaced: the guess that the ring's Mythic line counts only the Burn Crit Rate gained; the owner's "exactly 2" for Gloves of Plague and "about 6%" per heart hit; an earlier player's count of 51 boss hits; the made-up claw damage.
- Not settled: how long a claw takes to land (about 0.4 s), and the claws were dodged less often after the first 5 s than 85% accuracy minus 35% Evasion gives (about 12 of 42). Left as they were.
- Files changed: data/gear.yaml, data/enemies.yaml, data/heroes.yaml, data/items.yaml, data/config.yaml.

## 2026-12-26 — two more raid recordings from the owner (no web fetch)

- Read from stills of two raids by a build without Evasion: every boss hit, its damage and its time on the clock. The HP and Block lost match exactly. 40 boss attacks each; 4 and 2 of the 32 claw attacks missed (85% accuracy gives about 5), and none of the heart's 8.
- Corrected: the two claws' damage was swapped. Rampaging Claw is 1% (Powerful Attack 4%) and Chilling Claw 1.5% (Powerful Attack 5.5%).
- The same in all four recordings, and entered as the claws' hit times: seconds after the start, Rampaging Claw hits at 1.1, 2.2, 3.2, then 4 Powerful hits at 3.5, then once a second from 5.1, with 2 Powerful and 2 normal hits at 10.5. Chilling Claw hits at 1.0, 2.0, 3.0, then once a second from 4.9, with 2 Powerful hits at 6.2 and the next hit (6.9) as strong as those. So each claw skips one attack around 4 s, which the wings' texts don't explain.
- Also from the first two recordings: All DMG Increase and the damage type's own bonus (Burn DMG, Attack DMG) add up instead of multiplying. Burn and weapon damage numbers match within 1% that way; multiplied, Burn came out about 13% too high.
- Two raids by a third build (no web fetch), read from its Stat Details while paused: Iron Shield's "Every 4s" bonus came every 4s divided by (1 + Item Haste): about 2.6s at 53% haste, about 3.6s in the first two recordings. The wiki text has no word about haste. The owner (2026-12-26): haste speeds up every "Every X seconds" effect of an item; as far as they know, only pets and weapon ability timers ignore it. So it also counts for Infernal Shield and Cleric's Gloves. Hero skills (Price of the Pact, Instant Casting) ignore it too. Meow! with its Mythic blessing gave 0.3% ATK per spell hit, as entered. Burn damage numbers match the formula within 0.1% (that build has no All DMG Increase, so it says nothing about adding or multiplying it). Its breakdown pages give the same boss: Rampaging Claw 19 attacks (6 Powerful), Chilling Claw 13 (3 Powerful), heart 8, 4 misses in each raid.
- Cast times of the boss's weapons (assumption, not shown in game): Rampaging Claw 0.4s, Chilling Claw 0.45s, heart 0.8s. Worked out as the first hits' time minus when their cooldown (less the Blue Torch's refund) is up, and for the heart minus its 12s.
- One raid by a fourth build, a 5★ Acrobat (no web fetch), read from stills and its Stat Details while paused: All DMG Increase was +30% per evasion (the skill's 10% plus 20% from its Mythic blessing) and +60% at most, so two at a time, as entered. Burn and Primal Flame's damage numbers match All DMG added to Burn DMG and Attack DMG within 0.1% at +30% and +60%, so that holds for a second build. 40 boss attacks, 13 evaded.
- A second raid by that build, with the boss's item cards opened at 35% Evasion: both claws show 50% accuracy and the heart 65%, so the card's accuracy minus Evasion is the game's own number. 10 of 40 attacks evaded.
- The claws' fast bursts (4 hits at 3.5 s, 2 at 6.2 s, 4 at 10.5 s) never missed: 0 of 32 at 35% Evasion (the opening evade left out) and 0 of 40 without Evasion, in eight recordings. The game doesn't say so. Entered as `always_hits`. The claws' other hits missed 31 of 74 at 35% Evasion (50% expected) and 14 of 88 without (15% expected), the heart 11 of 32 (35% expected).
- Cast times of our own items (assumption, not shown in game), from when their cooldown is up to the damage number: Primal Flame and Archwizard's Ring 0.5s; Hunter's Bow, Shadow Hunter, Dagger (one clear hit), Archmage's Staff, Wyrdwood Staff and Training Staff 0.4s; Spark and Thunderstrike 0.3s after the staff lands. Spells went off after a staff that missed.
- Flameheart: Primal Flame's card shows 4.5 Burn per basic hit at +50% Burn Inflict, so the +3 isn't raised (1 x 1.5 + 3). It was 6 here.
- Archmage's Staff's "Spell DMG increases by 40%" adds 0.4x ATK to the spell: Thunderstrike's 1.2x hit for exactly 1.6x, not 1.68x.
- Spark and Thunderstrike give staffs 15% Haste (on their cards, checked by the owner). Two test fights by the owner, Training Staff with and without Spark's dot at 51% Item Haste: swings every 1.78s and 1.94s while Invincible (+35% Haste), so its cooldown is 3.6s (the wiki had 3.5s). Its card shows 2.4s before the fight's bonuses, which fits, and "On Attack: Activate Spell" instead of "Every 3.5s".
- Archmage's Staff: 1.40s between swings at 78% haste in two raids, so 2.5s (the wiki had 2.4s), and its card says 2.5s.
- The owner's nine codex cards of staffs (2026-12-26, no item bonuses; the damage numbers are x the account's ATK, and 50% Crit Rate and +50% Burn Inflict are the account's own). Changed: Wyrdwood Staff 3s (wiki 2.9), Astrape 2s (1.9), Lightning Rod Wand 2.5s (2.4). Confirmed as they were: Training Staff 3.6s, Archmage's Staff 2.5s, Flame Staff 2.6s and 3 Burn, Ice Spear Staff 2.5s, 2.5x ATK and 10 Freeze (0.1x ATK Block removed per Freeze), Staff of the Sage 2.3s, Maestro 2.2s, all ratios, accuracies and prices.
- Archmage's Staff's card says its Spells "deal an additional 0.4x ATK DMG" (the wiki: +40%). In the recordings that part is multiplied by DMG bonuses and crits (66.70M fits to the last digit, 57.7M if it came after them). Staff of the Sage and Maestro have the same words, so they now work the same way: an assumption, not measured. Other items with extra ATK damage (Erwen's Bow, Blood Frenzy, Meteor, Deep Impact, Hourglass) still add it after them.
- Spark costs 5 (the wiki had 6), confirmed by the owner.
- Files changed: data/enemies.yaml, data/config.yaml, data/gear.yaml, data/items.yaml.

## 2026-12-27: four more raid recordings (no web fetch)
- Two by the Raven build and two by the Mage build, read from stills and their result pages, for checking only: no data changed. The claws' fast bursts hit every time again (12 hits at 35% Evasion, 20 without), so now 0 of 104 missed in twelve recordings, 44 of them at 35% Evasion. 40 boss attacks in both Raven raids (21 and 22 evaded).
- Half stacks: Archwizard's Ring's 4 hits of 4.5 Burn gave 17 to 19, so the game doesn't strictly round up, then down for each item, as entered here. The average is the same; left as it is.
- Two more by a second Mage build (weaker, 5★ Meow Mage), read from stills, its gear and blessing screens and one result page. The claws' fast bursts hit every time again (20 hits without Evasion): 0 of 124 in fourteen recordings.
- In both raids the second Flame Surge (13.2 s) showed MISS and no row of Burns followed, while a surge that hits is followed by 9 double Burns within about 0.4 s. So a skill that fails its accuracy roll activates no Burn. The simulator let the Burns through, from an owner's rule of 2026-10-17. The owner (2026-12-27): Evade and dodge are the same thing, so an evaded skill does nothing either. No data changed.

## 2026-12-27: Raven's Call it Survival Instinct (wiki)
- https://overgearedhero.fandom.com/wiki/Raven (wiki API): "When receiving a lethal attack: Consume 5 Focus to evade the attack. The cost increases by 5 with each activation." The same as entered. It doesn't say that the damage becomes 1; that wording is Spiral Spear's ("reduce that DMG to 1").
- The official update notes don't mention the skill. The owner: the evaded blow uses up no Block and sets off no on-hit effects, because it's evaded. A blow that Spiral Spear reduces to 1 still sets them off.
- No data changed.

## 2026-12-27: a chapter fight recording (no web fetch)
- The owner's Meow Mage against Stitched Giant (chapter 160, round 4 of a Boss Rush), read from stills, Stat Details while paused and the result pages. Won in 7.8 s.
- Red Dragon (4★) dealt 691.7B to a boss shown with 1.72T HP: 40% of max HP. All DMG (+5%) and Final DMG to Bosses (+16%) don't raise it; they did here (842.5B). Entered as `flat`. Fire Fox and Raccoon have the same kind of hit but weren't in the recording, so they're unchanged.
- Cast times (assumption, not shown in game): Maestro, Staff of the Sage and Thunder Dragon land about 0.4 s after their cooldown is up, and the cooldown keeps running.
- Thunder Dragon's waiting hits came 0.02 to 0.08 s apart, about 0.055 s on average, not 0.02 s. Entered as 0.06 s for this item only.
- Matched as entered: Burn, Archwizard's Ring and weapon damage numbers, Final DMG to Bosses in chapters, Maestro's +0.6x ATK (raised by DMG bonuses and crits), Spell Amplification's +15% (adds to the other DMG bonuses).
- Not explained: Thunder Dragon attacked once about 0.3 s into the fight, before either staff.
- Files changed: data/items.yaml, data/pets.yaml.

## 2026-12-27: the round 5 test fight and item cards (no web fetch)
- The owner's Meow Mage against Crystal Golem (chapter 160, round 5), with a bag made to test one thing at a time, read from stills and the result pages; then the cards of its items.
- Again: Red Dragon exactly 40% of max HP (1.56T of 3.9T); Staff of the Sage, Maestro and Thunder Dragon land about 0.4 s after they're ready; Thunder Dragon's extra hits about 0.06 s apart.
- New timings: hats repeat Instant Freeze 0.20 to 0.22 s apart (9+ gaps); Heavy Rain sets off its spell about 0.2 s later (rough); Thunder Dragon lands about 0.2 s after the staff that set it off.
- New damage readings: Staff of the Sage adds 0.4x ATK to a spell; the golem's "Increase DMG taken from Weapon by 100%" adds to the DMG % bonuses (20.56M, 42.15M and 90.47M fit).
- Instant Freeze's card: "On Activation: Inflict 3 Freeze, then consume 25 Freeze to Stun for 0.5s." (wiki 0.25 s).
- Thunder Dragon's card: "On Enemy Stun: Crit DMG increases by 7%, then land a Critical Hit with a Attack." ("a Attack" is the game's own spelling.) In the fight: one extra attack 0.4 s after each Stun, and a normal hit on a stunned enemy, so it doesn't always crit then.
- Heavy Rain's card: "(Even when linked to other "Chain Magic" spells, it cannot activate itself.)" It's called "Chain Magic: Heavy Rain" there; our name is unchanged until the owner decides.
- Maestro set off spells with no Creature under its dots; that line was taken out of its text.
- The same bag in the simulator (150 runs) against the fight: Thunder Dragon 32.3 attacks (32 landed hits in game), Instant Freeze 19.4 (19), Staff of the Sage 8.2 (8), Maestro 7.6 (6), 10.6 s (10.7 s).
- Files changed: data/items.yaml, data/config.yaml.

## 2026-12-28: Friendly Dog, Dagger and Shadow Hunter in recordings (no web fetch)
- A player's chapter recording (Raven with Shadow Hunter, Dagger and Friendly Dog), read frame by frame, and the dog's codex card: 1.1x ATK, 3.7 s, 85%, "On [dot] Weapon Hit: 50% chance to Attack." The entry already had these numbers.
- The dog's four hits landed 0.4 s after they started: its own attack at 4.06 s (3.7 s at 1% haste, + 0.4 s), the others 0.4 s after a Shadow Hunter hit. It had no cast time in our data.
- The dog's chance: 4 extra attacks on 12 Shadow Hunter hits (one was still on its way when the fight ended), which alone didn't settle whether it rolls per hit or per attack.
- A raid recording from 2026-12-28 (Raven, Shadow Hunter, Dagger, Friendly Dog), result page: dog 12, Shadow Hunter 46, Dagger 19, Gloves of Plague 43 and 31. In simulated raids with 43 to 49 Shadow Hunter hits the dog lands about 26 when every hit rolls 50% (never 12 or fewer in 338) and about 14 when each attack rolls once, with 20 Dagger hits. So it rolls once per attack now, for every "On Weapon Hit: x% chance to Attack". The gloves still fit a roll per hit.
- Four raid recordings from 2026-12-25 and 2026-12-26 (Raven, Dagger next to Shadow Hunter), result pages: 19, 20, 20 and 20 Dagger hits on 56, 58, 58 and 60 Shadow Hunter hits. The simulator gives exactly that when every hit refunds 30% and what's past a full cooldown is kept; 17 to 18 when it's lost (the rule before).
- Files changed: data/items.yaml, data/config.yaml.

## 2026-12-28: Meow Missile in two recordings (no web fetch)
- Stills from a raid without a hat (Wyrdwood Staff, Training Staff, Wyrd Branch) and a chapter fight with Wizard's Hat.
- The first Missile landed about 0.24 s after the staff, repeats 0.1 to 0.4 s apart. Without a hat, one staff attack gave three Missiles twice, so a repeat can repeat again.
- Not settled: whether Wizard's Hat also rolls on the Missile's own repeats (the simulator says yes).
- Files changed: data/items.yaml.

## 2026-12-28: the owner's answers (no web fetch)
- "Transformation Magic: Heavy Rain" is now "Chain Magic: Heavy Rain", as on its card (seen 2026-12-27). Only this item; the old name still finds it in the search. Its id is unchanged, so saved builds keep it.
- When Celestial Shield saves you from a killing blow, you keep the Block the blow went through.
- Files changed: data/items.yaml.

## 2026-12-28: Violet Assassin and Broom, reported by players and confirmed by the owner (no web fetch)
- Violet Assassin takes up 3x2 cells in the game's bag (a player's screenshot), not a T (`### / .#. / .#.`, from the wiki). Its picture is unchanged.
- Broom: a 3 s cooldown (wiki 5.5 s) and 0.20x Block (wiki 0.05x). The player's own Broom reads 0.2018. Its card hasn't been seen, so the rest of its text is still the wiki's.
- Files changed: data/items.yaml.

## 2026-12-28: hero skill pictures of Erwen and Bjorn (wiki API)

| Source | Extracted | Data files |
|---|---|---|
| https://overgearedhero.fandom.com/wiki/Erwen | 2 skill pictures: Hero_Skill-Spirit_Affinity.png, Hero_Skill-Chasing_Arrow.png | `data/images/skills/spirit_affinity.png`, `chasing_arrow.png`, `data/heroes.yaml` (`icon`) |
| https://overgearedhero.fandom.com/wiki/Bjorn | 2 skill pictures: Hero_Skill-Giantization.png, Hero_Skill-Flesh_Burst.png | `data/images/skills/gigantization.png`, `flesh_burst.png`, `data/heroes.yaml` (`icon`) |

No numbers or texts were taken. The wiki's picture is called "Giantization", our skill "Gigantization": our name is unchanged until the owner decides. All are `source: wiki`, `verified: false`.

## 2026-12-28: skin texts per star level and the Double Up picture (no web fetch)

- `data/skins.yaml` `at_stars`: the per-star numbers already in each skin's own entry, laid out so the text can show one star level. No new numbers. Talin's Gift Box has none per star, so its text stays the same.
- `data/images/modes/double_up.png`: redrawn from a player's screenshot of the game's mode list, because the fan kit doesn't have it. Only the two figures: the red border and dark background are left out (owner, 2026-12-29).

## 2026-12-29: shop and arena rules for the arena puzzles

| Source | Extracted | Data files |
|---|---|---|
| https://overgearedhero.fandom.com/wiki/Shop, /Arena, /Gameplay_Overview, /Backpack (wiki API) | The shop shows 4 items, a reroll costs 1 coin, a sale is half price | `data/config.yaml` (`shop`) |
| https://overgearedhero.com/en/notice (update notes, searched for the arena; 1.36.0) | In the arena a reroll costs 1 coin more every 50 rerolls | `data/config.yaml` (`shop.reroll_cost_up_every`) |
| https://dumbgamelab.com/ref/en/overgeared-hero | Looked at its shop odds per chapter round; not used, the owner's odds are | none |

- From the owner (no web fetch): each slot shows common, uncommon, rare, epic and merged items 20% each; merged ones are of any rarity evenly and always on sale; the leagues' stars (`data/arena_leagues.yaml`).
- Not known: how often other items are on sale, whether Mimic 5★ pays 2 coins per merge, whether a Hammer stays after making a Pile of Gold. Marked [UNVERIFIED].
- Answered by the owner later that day: merged items cost half their value rounded up (the same as they sell for); Large HP Potion takes two HP Potions and Wooden Shield two Bucklers (the wiki lists one; changed in `data/items.yaml` with a correction); an arena bag starts with 50 coins, skins and auras can add some, and 90 to 140 in all is about the limit with a 5★ Mimic (`data/arena_leagues.yaml`).

## 2026-12-30: the owner's video of an arena shop (no web fetch)

| Source | Extracted | Data files |
|---|---|---|
| The owner's recording, read frame by frame | The item the wiki calls Pile of Gold is called **Pile of Coins** in the game | `data/items.yaml` |

- 32 shops, 128 slots: 28 merged items (22%, fits the owner's 20%); 9 of the other 100 on sale, so `shop.other_sale_pct: 9` (4 to 16 is possible). All prices fit our data.
- Mimic 5★ pays 2 coins per merge and could be used again every time; the Hammer stays after making a Pile of Coins; the pile sells for 4.
- Geezer: 4 merged items, the first free, the others half price, 3 free rerolls. With Geezer's, 44 merged items: 8 uncommon, 22 rare, 14 epic, none Legendary, so `shop.merged_rarities` leaves Legendary out. The owner: assume the same chance for each rarity.
- The owner the same day: an arena bag starts with 52 coins (`shop.start_coins`).
- Changed: `data/config.yaml` (`shop`), `data/arena_leagues.yaml` (`realism` instead of `coins`), `data/arena_builds.yaml`.

## 2026-12-30: the owner's second video of an arena shop (no web fetch)

| Source | Extracted | Data files |
|---|---|---|
| The owner's recording, read frame by frame | The Anvil costs 8 coins (the wiki: 4) and the Golden Hero Statue 8 (the wiki: 5) | `data/items.yaml` |

- 42 shops, 168 slots. Both videos together: 60 of 296 slots merged (20%, as the owner said), 19 of the 236 others on sale, so `shop.other_sale_pct: 8`. Merged items by rarity: 16 uncommon, 37 rare, 23 epic, none Legendary.
- It started with 60 coins (50, 10 from a PvP aura, and 1 from an ad), took 41 rerolls at 1 coin and ended with a bag worth about 82.
- The owner went over the simulator's rules for a Mythic Divine Smite the same day and says they sound right (`data/gear.yaml`, notes).

## 2026-12-30: how many slots Red Sun Rebecca's quest needs

- Looked at: https://overgearedhero.fandom.com/wiki/Rebecca, https://overgearedhero.com/en/notice/update-notice-version-1-37-0/, https://overgearedhero.com/en/notice/update-notice-version-1-41-0/
- Found: the quest's text, as already in `data/skins.yaml` ("fill the designated slots with Rare-grade or higher [Armor]"). None of them says how many slots. Nothing was taken from them: the 8 slots in `data/skins.yaml` are from the owner's screenshot of the same day.

## 2026-12-30: players' in-game cards from the suggestions forum

No website was opened. Read from the pictures in the posts:

| Source | Extracted | Data files |
|---|---|---|
| "Gladius possibly doing too much dmg?" (Codex picture and a chapter video) and the stun cards | Gladius: value 7, accuracy 85, its bonus is a flat 0.3x ATK; Stone Hammer: value 9 | `data/items.yaml` |
| The two posts about the Lance (pictures) | Its dots are beside its lowest slot | `data/items.yaml` |
| Stun cards with +20% Stun Rate and a 25% lowered Stun Resist | 45% → 65.2%, 60% → 87%, 40% → 58%, 70% → 100%: chance × (1 + 20% + 25%) | `data/stats.yaml`, `docs/combat-mechanics.md` |

## 2026-12-31: damage from Block in the arena, from the owner's arena recording (no web fetch)
- Plate Helmet's card during the fight: "Weapon deals extra DMG equal to 0.7% of current Block" (15% in the Codex, / 20 = 0.75%).
- Divine Smite's card in the same fight (Rebecca, 2 Plate Helmets on it): 127.0M DMG at 4.03B Block, 138.8M at 4.42B, 146.8M at 4.69B: 3% of the Block gained, so Courage to Protect All is divided by 20 as well.
- Staff of Vitality's "On skill activation, increase healing by 25%" stacks: a second recording shows Healing Power at -30, -5, 19 and 44% in one fight. The simulator already did this.
- Broom gives 0.05x Block, as on the wiki: the owner's card reads 2.69M at 53.87M HP, and two arena recordings show 97.95M and 75.42M at 1.96B and 1.51B max HP. The 0.20x of 2026-12-28 (a player's 0.2018) is dropped; the 3 s cooldown stays.
- Files changed: data/config.yaml (`pvp.block_dmg_pct_divisor`), data/items.yaml (Broom), data/gear.yaml (a note).

## 2027-01-01: Intermediate Magic: Ignite is Rare, and notes brought up to date (no web fetch)
- Ignite's card in the owner's screenshot of 2026-12-13 reads Rare, 6 coins, Supply Cost 4. The wiki (Uncommon) was wrong, which is why it was missing from the Wizard's cost 3 group on 2026-12-24.
- Notes that were out of date, no number changed: Ring of Chaotic Spikes Mythic, Flora's Debuff Resist, Burn's 50% chance, the claws' bursts, Maestro, Plate Helmet's recipe, the dearest real arena bag.
- Files changed: data/items.yaml (Ignite), data/gear.yaml, data/pets.yaml, data/arena_leagues.yaml, data/enemies.yaml, data/statuses.yaml, bot/config.yaml, docs/wiki-data/corrections.md (notes).

## 2027-01-02: what the mummies' Seal is (wiki, nothing changed in the data)
- https://overgearedhero.fandom.com/wiki/Enemies (through the wiki's API): Forgotten Mummy (Minion), Unearthed Mummy (Elite) and Ancient Mummy (Boss), "Chapters 151+, Double Up Mode": "Whenever hit by an attack that is not Critical Hit, Seal the attacking weapon temporarily. DMG taken from Critical Hits is greatly increased." No length of the Seal is given.
- https://overgearedhero.fandom.com/wiki/Chapter_Challenge: the same monsters have the traits Non-Crit Seal and Critical Hit Vulnerability. Not checked in game.
- Files changed: none in data/ (docs/combat-mechanics.md mentions it).
