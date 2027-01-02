# How the simulator thinks combat works

This is my whole model of a battle: every mechanic, what order things happen in, and how they interact. It describes what the code does today (last checked in full: 2026-12-24), not individual items. `tests/data/docs-up-to-date.test.ts` compares its main numbers with the code. Use it to spot where my model and the game disagree.

**Where each rule comes from:**

- **[you]**: you told me or measured it in game.
- **[config]**: an unconfirmed setting in `data/config.yaml` (marked `[UNVERIFIED]` there). Change it there if the game behaves differently.
- **[reading]**: my reading of item, skill or pet text. A reading that changes a result is also shown as a warning in battle (see §14).
- **Measured in a recording**: how sure we are, and what would disprove it, is in the table right below.
- No tag: the rule comes from the SPEC or wiki notes, or the code needs it to work at all.

### How sure we are

These were read from your recordings. They're readings, not facts: **your newest in-game evidence beats this table, the code and the tests.** Whoever sees a conflict tells you, then changes the rule and its test.

| Rule | Where it's set | How sure | From | What would disprove it |
|---|---|---|---|---|
| Divine Smite, Mythic: 9 Divine Protection from its skill and 3 for every 1.0x Block gained, Block at the start of battle included; one stack for every instance of damage from any source, no cap | its entry in `data/gear.yaml` | The wiki's text; you say it sounds right | you, 2026-12-30 | another count of Divine Protection at the start or after 8 s |
| A Sealed weapon's skill stops charging while the Seal lasts, and then goes on from where it was | `seal_gear_skill` | The charge bar under the fighters stands still during every chain in four arena recordings, for Elderwood Bow and Primal Flame (never Sealed: full after exactly 8.0s; Sealed twice for 0.6s: 9.2s). Other weapons are assumed alike. It corrects "it keeps charging" of 2026-12-31 | measured, 2027-01-01 | a recording of another weapon whose bar moves while it's chained |
| A skill that is under way when the Seal comes still goes off; but if its own hit is answered by a Seal (Mithril Shield), only the hit counts and its "On Skill Hit" lines don't run | none | You said a Sealed Primal Flame can still use its ability; Elderwood Bow's two answered skill hits gave no Poison Explosion. That Primal Flame's Burn stops the same way is assumed | you, 2026-12-31; measured twice, 2027-01-01 | a recording of a Primal Flame skill that Mithril Shield answers |
| Venomous Spider 5★ doubles the Poison of the hatched spiders, not of the hatching | `spawn_inflict_multiplier` in `data/pets.yaml` | On the cards: sacks 7.5 and 15, spiders 6 and 30, all with +50% Poison Inflict | cards, 2027-01-01 | a fight where a sack's hatching lands doubled |
| Instant Freeze stuns for 0.5s | its entry in `data/items.yaml` | On the card | card, 2026-12-27 | a card with another number |
| Heavy Rain can't set itself off through other spells | `spell_chain_returns` | On the card | card, 2026-12-27 | a card without that line |
| Thunder Dragon on a Stun: +7% Crit DMG and one extra attack that crits, 0.4s later | its entry | On the card; the 0.4s in one fight | card and test fight, 2026-12-27 | a Stun without the extra attack, or a normal hit in it |
| Red Dragon deals a flat % of max HP, not raised by DMG bonuses | `flat` in `data/pets.yaml` | Measured, two fights | chapter 160 rounds 4 and 5, 2026-12-27 | its first number isn't exactly 40% (4★) of the enemy's max HP |
| Staff of the Sage, Maestro and Thunder Dragon land 0.4s after they're ready; the cooldown keeps running | `cast_s` | Measured, two fights | the same | a first hit at another time than cooldown ÷ (1 + haste) + 0.4s |
| Thunder Dragon's extra hits come 0.06s apart | `hit_spacing_s` | Measured, two fights (0.02 to 0.08s) | the same | a slow-motion recording with another gap |
| Staff of the Sage adds 0.4x ATK to a spell | its entry | Measured, one fight | test fight, 2026-12-27 | a normal hit that doesn't fit |
| Hats repeat a spell without an attack 0.2s apart | `recast_seconds` | Measured, one fight, only on Instant Freeze (9+ gaps of 0.20 to 0.22s) | the same | two repeats at once, or another gap |
| Heavy Rain sets off its spell 0.2s later | `spell_chain_seconds` | Measured, one fight, a rough reading | the same | a spell with a visible number that comes at another time |
| A staff's Thunder Dragon lands 0.2s after the staff | `activated_cast_s` | Measured, one fight, several times | the same | another gap in a new recording |
| Meow Missile lands 0.24s after the staff that sets it off, and each of its own repeats 0.24s after the hit before | `cast_s` | Measured, two fights; an average (repeats came 0.1 to 0.4s apart) | a raid without a hat and a chapter fight with one, 2026-12-28 | a recording with a clearly different average |
| Meow Missile's repeats can repeat again: every hit rolls the 75% on its card | its entry | That repeats repeat is measured (one raid without a hat: twice, one staff attack gave three Missiles). The 75% isn't: two real raids had 24 and 25 Missile hits where the simulator expects 32 or 33 | the raids | nothing more than two Missiles per staff attack, or counts in the mid 20s, in more raids without a hat |
| Wizard's Hat also rolls on Meow Missile's own repeats | `recast.chain` | **Not measured**, assumed. The fight with a hat only shows that the hat repeats the Missile | | many staff attacks with a hat that give clearly fewer Missiles than the simulator |
| Meow Missiles that wait in line (hats, two staffs at once) come 0.2s apart | `hit_spacing_s` | Measured, one fight, a rough average (0.1 to 0.3s) | the chapter fight | another gap in a new recording |
| Blizzard's Seal and Freeze come with its hit, not when it's set off; a hit that Mithril Shield answers does neither | its entry in `data/items.yaml` (`on_hit`; the card says "On Activation") | Measured, one fight: 6 of 6 clean hits did both, and 8 answered hits, 3 misses and about 8s of Invincible did neither | arena recording, 2027-01-01 | a Blizzard that misses or is answered by Mithril Shield and still seals or adds Freeze |
| Blizzard lands 0.4s after it's set off | `cast_s` | Measured, one fight, 4 times (0.37 to 0.44s, from Witch's Mirror's Block to the hit) | the same | another gap in a new recording |
| DMG Reduction comes off the attacker's DMG % bonuses (type, All DMG, Berserk) instead of multiplying the finished blow; Final DMG multiplies what's left | `dmg_reduction_mode` | Measured, six fights (also against 25%, 28% and 31%): more than 25 different damage numbers of weapon hits and Poison fit within 0.3%, with and without Berserk, against 25% to 57%. Burn, Spike and monsters are assumed to work the same | arena recordings, 2027-01-01 | a hit that grows by exactly 65% at 9 stacks of Berserk against an enemy with DMG Reduction |
| Mithril Shield's 40% and the 25% floor are shares of the blow before DMG % bonuses and Final DMG; two shields that answer take off 80% | the same | Measured, three fights (two shields at once: one hit). The attacker's ATK and Final DMG in PvP were worked out, not seen | the same | an ATK or Final DMG in PvP in the attacker's stats that doesn't fit: the Rose needs 9.65M ATK and +19% |
| Debuff Resist comes off the inflict bonuses | the engine | Measured, three fights: 5 Poison with +50% was 6 against 30%, 13 eggs out of 13, and 5 or 6 against 40%; Ignite's 10 Burn with +50% was 8 against 70%, every time | the same | 5 Poison with +50% that lands as 5 against 30% |
| Spider eggs hatch one by one, at a random moment 0.3 to 2.3s into the fight | `at_s_max` in `data/items.yaml` | Measured, two fights (26 eggs, 0.38 to 2.2s). Hefty Egg Sack and Poison Bug Egg have the same words and are assumed alike | the same | an egg that hatches after 2.3s |
| Friendly Dog lands 0.4s after it starts, on its own cooldown and when a hit sets it off; the cooldown keeps running | `cast_s` | Measured, one fight (all 4 hits) | chapter recording, 2026-12-28 | a dog hit at another time than 0.4s after the hit that set it off |
| "On Weapon Hit" counts each hit of a multi-hit attack | the engine | Measured on Dagger's refund and Gloves of Plague, five raids | raid recordings, read 2026-12-28 | a Dagger or gloves next to Shadow Hunter with clearly fewer activations than that |
| "On Weapon Hit: x% chance to Attack" rolls once per attack, not for each of its hits | `chance_to_attack_rolls` | Measured on Friendly Dog, one raid: 12 dog hits on 46 Shadow Hunter hits (once per attack gives about 14, every hit about 26, never 12 or fewer in 338 simulated raids); a chapter fight fits too (4 extra attacks in about 9). The other dogs, Beast Hunter and the harpoons are assumed to work the same | raid and chapter recordings, 2026-12-28 | two dog attacks set off by one Shadow Hunter attack, or about half as many dog hits as Shadow Hunter hits |
| What a cooldown refund gives past a full cooldown counts for the next one | `refund_carries_over` | Measured on Dagger, four raids: 19, 20, 20 and 20 hits on 56, 58, 58 and 60 Shadow Hunter hits, exactly what the simulator gives (17 to 18 when it's lost) | the same | a Dagger with fewer hits than that |
| "Increase DMG taken from Weapon by 100%" adds to your DMG % | `attack_vulnerability_mode` | Measured, one fight (three damage numbers) | the same | a normal hit that fits 2x on top |
| In chapters Berserk starts 20s into the fight, when the clock shows 10 | `berserk.start_seconds` | Measured, two fights (a Boss Rush of chapter 165 and a fight of chapter 119) | the chapter recordings, read 2027-01-02 | a skull over an enemy before the clock shows 10 |
| Critical Hit Vulnerability adds to Crit DMG instead of multiplying the crit | the engine | Measured, one fight: four weapons' crits were all 5.11x their normal hit (1 + 1.11 + 3). Multiplied it would need a Crit DMG of 28%, below the 100% everyone starts with | chapter recording, read 2027-01-02 | a crit that fits 4x on top |
| A monster's hits follow the same DMG Reduction rule: it comes off its Berserk bonus | `dmg_reduction_mode` | Measured, one fight: 19 hit sizes of three attacks over 7 Berserk stacks against 37% | the same | a Berserk hit that fits bonus × (1 − reduction) |
| A "Lose HP" you can't pay in full takes nothing, and what it buys doesn't happen (Berserk Potion's Haste, Infernal Shield's Block) | `self_hp_loss_short` | Measured, one fight: at 5% HP two of three Berserk Potions (20% each) and every later one took no HP, and Infernal Shield's "every 5s" (5%) gave Block once in 24s. The potions' Haste isn't on the screen, but the Wish count over the fight (26, 51, 79, 100, 121) only fits without it (28, 53, 85, 103, 119; with it 28, 63, 101, 135, 164) | a player's chapter 119 recording, 2027-01-02 | HP that drops to almost 0 by a "Lose HP", or Block from Infernal Shield at 5% HP or less |

Assumed along with them: Drizzle works like Heavy Rain, two hats that hit at once repeat one after the other, and Thunder Dragon's extra attack counts as a spell activation for the hats.

---

## 1. Before the battle: your numbers

### 1.1 Account stats

- **HP, ATK and Initial Block** are typed in exactly as the game shows them, gear included. They are never multiplied again. [you]
- **Every other stat** (Crit Rate, Crit DMG, Burn DMG, Item Haste, Burn Inflict, …) is calculated from these sources, added together: [you]
  - **Gear stat lines**, up to the rarity the gear is equipped at (`data/gear.yaml`, each piece's stat lines). S gear starts at epic, so the wiki's numbers are already the epic version: rare-and-below lines that change a base number aren't added again. [you]
  - **Weapon bonus stat** (e.g. Primal Flame's Crit Rate). It grows with rarity **and** tier and is the same for every weapon: epic +0 to +2 = 12.5 / 15 / 17.5%, legendary +0 to +3 = 25 / 30 / 35 / 40%, mythic +0 to +4 = 50 / 55 / 60 / 65 / 70%. [you] [config: `gear.bonus_stat_known`] Common, uncommon and rare values aren't known: type the value the game shows on the weapon in the Gear box. Until you do, the bonus is **not applied** and red warnings say so. A typed value always wins.
  - **The active hero's stat blessings** (All DMG, Crit DMG, [Creature] DMG, …).
  - **Owned auras' ownership effects**, at their star level. They always apply, equipped or not. [you]
  - **The equipped weapon's artifact** (main stat 25% at 0★, +3% per star, plus its special ability) and **owned relics** (1% at 0★, +1% per star). [you] Their HP and ATK ownership lines aren't added: those are already in the typed-in numbers.
- Two copies of the same ring or glove count as two pieces. [you]
- **Detailed stats** on the Battle page lists each calculated stat with where it came from.

### 1.2 Each item's numbers

- **Damage per hit** = the item's ratio × your ATK.
- **Its damage bonus (type %)** = Attack DMG Increase (weapons only) + any matching tag stats (e.g. [Creature] DMG, or Snowman DMG for Mr. Snowman) + tag blessings, which are added per item because they aren't on Stat Details. [config: `tag_bonuses_in_stat_details: false`]
- **Cooldown**: the item's base cooldown, with Item Haste and haste from passive effects.
- **Accuracy**: the item's accuracy + Accuracy Bonus.
- **Crit chance**: the item's crit + Crit Rate.
- **Crit damage**: Crit DMG (default 100%, so a crit deals 200%) + the item's own crit damage + the target's Critical Hit Vulnerability. With 111% Crit DMG against 300% Vulnerability a crit is 5.11x a normal hit. [measured in one chapter recording]
- **Passive "+x% to items" effects** from bag items are part of these numbers before the fight starts. Hero-skill and pet passives are added when the battle starts.

### 1.3 Things placed at the start

- **Pets and skin skills that summon items** put them into empty bag cells: biggest shape first, each unrotated in the first spot it fits, scanning left to right, then top to bottom. While building they show as shadows that any other item can go over; the ones that no longer fit are left out. Summoned items already in the bag count towards the number summoned. [you]
- **Enhanced cells**: you mark them by hand for Venom's and Cecilia's skills. Items covering them get the "enhanced" effects.
- **Both sides fight by the same rules**: a build against a player works the same whichever side it's on. (Bonuses that count stacks, like Cobra Whip's Haste per Poison, were missing on the opponent's side until 2026-12-30.)

---

## 2. Who can have effects ("effect owners")

- **Bag items.** Many reach other items through their **dots**: a dot covering part of another item means "this item affects that one". Dots only count the items they actually touch.
- **Gear**, placed in the bag like items:
  - **Gear weapons** have a basic attack that fires at 0s and then on its cooldown.
  - Weapons can also have a **gear skill**: on a fixed timer, or a Skill Gauge filled by charge effects. Meteor Hammer's skill (activates in Berserk) isn't simulated yet.
- **Hero skills** of the active hero (all 46 are entered), **skill links** and **skin skills** (when their quest is met). In a two-hero build, both heroes' skills count. They're owners outside the bag and appear as their own rows in the results.
- **Pets** with battle skills: each pet that's switched on is an owner outside the bag, with only the effects for its star level. They have their own rows in the results.
- **The enemy**: either typed-in attacks, or a full build that works exactly like yours (§12).

Item effects and status effects are separate systems. Item effects are triggers and actions on items. Status effects are stacks on a fighter (Burn, Freeze, …).

---

## 3. The clock

- The battle runs in **ticks of 0.02s** [config: `tick_seconds`, unconfirmed: real frame timing may vary per item]
- Inside a tick, your side is processed first [config: `side_order`; `random` = a seeded coin flip each tick and at the start of battle]. A fighter who reaches 0 HP stops acting **at once**: no more attacks, effects or damage that tick, so the first killing blow wins. [you] [config: `death_timing: immediate`]

### 3.1 Start of battle (tick 0)

All start-of-battle and passive actions run in priority order, lower first [config: `battle_start_priority`]. Ties go by side (yours first), then bag position (top to bottom, left to right).

| Priority | What happens |
|---|---|
| 10 | Stat changes ("+x% Haste", combat stats, "items inflict x% more") |
| 20 | Applying statuses (Torch's Burn lands before anything hits) |
| 25 | Cleanse, remove or steal statuses |
| 30 | Gain Block, heal, lose HP |
| 35 | Seal |
| 40 | Remove Block |
| 50 | Damage (Red Dragon), attacks and activations by Start of Battle effects |
| 60 | **Gear weapon basic attacks** (Divine Smite), after every Start of Battle effect of both sides [you, 2026-12-30] |

- Normal items **don't** attack at the start. They begin their first cooldown.
- The enemy's starting statuses are applied when the fight sets up, before this.

### 3.2 Every tick after that, in this order

1. **Berserk** stacks update (§10).
2. **Queued steps** due this tick run: the next hit of a multi-hit attack, the next activation of "Activates Burn N times", the repeat of a crit Burn (§5).
3. **Status timers**: Poison and Regen tick on a **global 2s timer from battle start**, not from when the stacks were applied. [you]
4. **Effect timers** ("Every 4s: …"). These are also counted from battle start. On items and gear, **haste shortens the interval** like a cooldown: 4s at 53% haste is about 2.6s. [you] It uses the item's own total haste (Item Haste, haste from other items, Swift, Berserk). Freeze doesn't slow them (not measured). Pet skills, gear weapon skills and hero skills (Price of the Pact, Instant Casting) are never changed by haste [you]; skin skills are treated the same.
5. **Execute checks** ("execute the enemy when …").
6. **For each side, for each item:**
   1. Its gear skill timer advances. A skill that's due activates.
   2. Its cooldown advances. A full cooldown activates the item.
7. **Deaths** are settled (§11).
8. **Expiry**: timed stacks, timed stat changes and Seals whose time is up end. The log says when each one ends. Something applied at tick t for d seconds is active through tick t + d.

---

## 4. Cooldowns and activations

- **Cooldown** = base ÷ (1 + haste%) × (1 + Freeze stacks ÷ 100), with no minimum since 2026-11-06 (an item still acts at most once per tick).
  - **Haste** = Item Haste + haste from effects + Swift stacks (+1% each) + Berserk haste.
  - **Freeze** slows only bag items, not gear skill timers. It has no cap.
- An item fills its cooldown each tick. When full it activates. At most **one activation per tick**, and leftover progress carries over to the next cooldown. That goes for "Refunds x% of Cooldown" too. [config: `refund_carries_over`]
- **Stun** stops all of the holder's cooldowns from progressing.
  - It does **not** pause gear skill timers. [you]
  - Stun Rate raises the chance itself, it isn't added to it: 45% with +20% is 54%. [you, 2026-12-30] An enemy's Stun Resist below 0 (Guard's Gloves, up to -25%) is added to the Stun Rate first: 45% × (1 + 20% + 25%) = 65.2%, and 60% is 87%, 40% is 58%, 70% is 100% (a player's in-game cards, 2026-12-30).
  - Stunned while already stunned: the stun refreshes to whichever duration is longer. [you]
- **Seal** disables one item: no cooldown progress, no effects, no attacks.
  - It can land on gear too, the weapon and rings included. [you, 2026-12-31]
  - A Sealed weapon doesn't attack and its skill doesn't charge; once the Seal ends, the charge goes on from where it was. [measured, 2027-01-01] [config: `seal_gear_skill: pauses`]
  - A skill that was already under way still goes off, with its own lines (Primal Flame's "On Skill Hit: Activates Burn 9 times"). [you, 2026-12-31] If Mithril Shield answers the skill's own hit, only the hit counts. [measured, 2027-01-01, Elderwood Bow]
  - A Seal that lands with a hit comes before that weapon's own On Hit effects, whatever seals it: the hit deals its damage and the rest doesn't happen. Other items that watch the hit (Ice Gloves) still work. [your recording and a tester, 2027-01-01] The tester says the mummies' Seal (hit without a Critical Hit) works the same. Mummies aren't in the simulator yet; when they are, their Seal has to be a `before_attacked` effect.
  - **Blizzard against Mithril Shield**: Blizzard seals its 3 items and inflicts its 10 Freeze when it hits, 0.4s after it was set off. Each Mithril Shield that isn't Sealed first rolls its 50% to seal that Blizzard for 0.6s. If it comes up, the hit deals its (reduced) damage and does nothing else: no Seal, no Freeze. A miss and a hit on an Invincible enemy do neither either. A Blizzard already on its way when it gets Sealed still lands, for damage only. [your recording, 2027-01-01; before that the simulator sealed the 3 items first, also on a miss]
- **Activation:**
  1. The `on_activation` / "On Use" effects fire.
  2. If the item has damage, it attacks.
  3. Items with "attacks N times per battle" stop after N.
- "Attack 0 ~ N more time(s)" (Intermediate Magic: Spark, Thunderstrike, Lightning Storm, Firestorm, Thunder Dragon): after each activation, 0 to N more activations at random, 0.02s apart (the hit queue; Thunder Dragon 0.06s, see §5). Each extra attack is an activation of its own, so On Activation effects and dot watchers (Witch's Mirror, Wizard's Hat, "On Spell Activation") see it again (user, 2026-10-17).
- "Activate an item" effects can chain, and no limit is known (user, 2026-10-17: the game has no chain cap; but on 2026-12-12 the owner saw the Lightning Rod and Instant Freeze loop fizzle out after about 8 rounds, and whether that's a limit or the Freeze running out isn't known). An item that another activation sets off (Lightning Rod's "On Enemy Stun: Activate [dot] Spell") activates after that activation finishes all of its own effects, in the same tick. So Instant Freeze spends its 25 Freeze before the Stun's Rod activation fires it again, and the Rod → Stun → Instant Freeze chain stops by itself once the enemy has under 25 Freeze.
- A spell set off by another spell's own On Activation (Heavy Rain, Drizzle) goes off 0.2s later [config: `spell_chain_seconds`], and such a chain never comes back to a spell already in it: "it cannot activate itself" on Heavy Rain's card. [config: `spell_chain_returns`]
- The only cut-off is a simulator guard against a hang (`combat.max_chain_depth`, 400 steps). It's not a game rule, and hitting it shows as "Simulator bug". Effects that set each other off that deep inside one another in one moment (Frost Spirits whose attacks bring the Freeze for the next attack) stop the battle: the side whose items loop loses it, so no score or search is won by a bug. What the game does with such a bag isn't known.
- **Recasts** ("activate again": Wizard's Hat, Mage's Hat): [you] [config: `combat.recast`]
  - Each hat rolls on its own, and a recast is a spell activation too, so the hats roll on it again.
  - A spell that attacks puts its recasts in the hit queue, 0.02s apart (not measured; Meow Missile 0.2s, see §5). Other spells act again 0.2s after their last activation, one repeat after the other. [config: `recast_seconds`]
  - A spell that reads statuses (Instant Freeze, Charm) acts **once per tick**: more activations in that tick are wasted, though Witch's Mirror still sees them. Repeats by hats aren't in the same tick any more, so they aren't wasted.
  - At most 50 recasts of one item per tick, a guard against a hang, not a game rule.
- **An item with several "When HP is below x%" lines** (Wooden Shield: heal, Regen, less DMG taken) uses them all at once: its heal doesn't stop the other lines.
- **Sealed "When HP is below x%" items** (Black Feather) aren't used up while Sealed: they fire once the Seal ends, if HP is still that low. [you] [config: `hp_below_waits_for_unseal`]
- Spending stacks ("spend 25 Freeze") is a cost, not removing a buff. Steal-on-remove (Trixie) and Witch's Mirror's "If removed" don't see it, and only buffs can be stolen.
- **Gear skills** are on a fixed timer that haste and Freeze never change. Skill Gauge skills fire at 100% gauge. "Refunds x% Skill Charge" moves a timer skill forward by x% of its interval.

---
- **Cast time** (`cast_s`, measured in raid recordings, an assumption): an attack or activation goes off that long after it starts, while the cooldown keeps running. Primal Flame and Archwizard's Ring 0.5 s; Hunter's Bow, Shadow Hunter, Dagger, Friendly Dog, Blizzard, Archmage's, Wyrdwood and Training Staff 0.4 s; Staff of the Sage, Maestro and Thunder Dragon 0.4 s (Thunder Dragon only 0.2 s when a staff sets it off, `activated_cast_s`); Spark and Thunderstrike 0.3 s and Meow Missile 0.24 s after the staff lands, also when the staff misses. Other items have none yet, because they weren't in a recording. Extra hits and recasts add none, but Meow Missile's own "activate again" does: each repeat takes another 0.24 s.

## 5. Multi-hits and sequences

**Every step of a sequence goes out of the hit queue, 0.02s apart** (user, 2026-11-06, measured on Primal Flame). [config: `hit_queue_seconds: 0.02`] This covers:

- the hits of a multi-hit weapon attack ("attacks 3 times" = hits at t, t+0.02, t+0.04)
- the hits of a gear skill
- "Activates Burn N times": each activation is its own tick, and each uses the Burn stacks there are **at that moment**
- **crit repeats**: a crit Burn under Primal Flame mythic deals its damage twice, the second time 0.02s later, and the next activation waits for it
  - so 9 activations that all crit = **18 damage events**, matching what you see in game
- pet attacks that hit several times (White Wolf Captain's 3 hits)

An item can have its own spacing (`hit_spacing_s`) for its extra attacks, recasts and hits that wait in line. Two have one: Thunder Dragon 0.06s and Meow Missile 0.2s. The Burns its hits set off aren't slowed.

A sequence stops if the fight ends. Gauntlet clears queued steps between fights.

---

## 6. One hit, start to finish

This order applies to weapon hits and gear skill hits. Gear skill hits count as weapon hits: they roll accuracy and trigger Burn, Spike and on-hit effects. [you]

1. **Invincible** defender: no hit at all.
2. **Evade** (e.g. Raven's Outlaw Tactics): the hit misses and counts as a dodge.
3. **Accuracy roll.**
   - Hit chance = item accuracy + accuracy bonuses + Focus (+1% per stack) + Berserk accuracy + accuracy gained in battle − defender's Evasion − Dodge (+1% per stack).
   - It's clamped to **25%–100%**. A miss fires the defender's `on_dodge` (at most once per tick per effect).
   - "Always hits" items skip this roll.
   - A gear skill that misses or is evaded does nothing at all: Primal Flame's Flame Surge then activates no Burn (raid recordings for a miss; Evade the same [you], 2026-12-27).
4. **Crit roll**: item crit chance + crit gained in battle − the attacker's Crit Rate Reduction (Phoenix). **Crit Rate has no cap** [you]: at 100% or more every hit crits once, and what scales with Crit Rate keeps growing.
5. **Damage** =
   - base × (1 + Total ATK % gained in battle)
   - × (1 + type% + All DMG% + Berserk DMG% − the defender's DMG Reduction) [config: `all_dmg_mode: additive`, measured in raid recordings; `dmg_reduction_mode: additive`, measured in arena recordings, see §7]
   - × (1 + Crit DMG%) if it crit
   - × (1 + Hawk Eye bonus) if Hawk Eye procced
   - \+ extra damage from current Block (Rebecca)
   - all × (1 + Final DMG vs Bosses %) against a boss.
   - type% also includes "DMG vs Stunned" while the defender is stunned, and the defender's Attack DMG Vulnerability (+100% on a base of +10% = 2.1x, not 2.2x).
   - an attack that "lands a Critical Hit" (Thunder Dragon when the enemy is stunned) skips the crit roll. Its other hits on a stunned enemy roll as usual.
6. **Before attacked**: the defender's "On Attacked: chance to reduce DMG taken" effects can cut this hit.
7. **Taking damage** (§7).
8. **Statuses that react to weapon hits:**
   - the attacker's **Vamp** heals the attacker
   - the defender's **Burn** deals Burn damage
   - the defender's **Spike** damages the attacker
   - each is one roll for all its stacks.
9. **Item triggers**, in order:
   1. `on_hit` (or `on_skill_hit` for a skill)
   2. `on_weapon_hit`
   3. `on_crit`
   4. the defender's `on_attacked`

---

## 7. Taking damage

The same path for every kind of damage (weapon, skill, status, effect):

1. **Invincible**: no damage.
2. **Reductions and vulnerabilities.** DMG Reduction comes off the attacker's DMG % bonuses instead of multiplying the finished blow. [config: `dmg_reduction_mode: additive`, measured in six arena recordings]
   - Damage = blow without bonuses × (Final DMG × (1 + DMG % bonuses − DMG Reduction) − what Mithril Shield and the like take off this hit).
   - Example: +45% DMG against 57% DMG Reduction is 0.88x, not 1.45 × 0.43 = 0.62x. The more DMG % the attacker has (Berserk too), the less your DMG Reduction is worth.
   - DMG Reduction (weapon, skill and status damage)
   - Attack DMG Reduction (weapon and skill). Attack DMG Vulnerability isn't here: it adds to the attacker's DMG % bonuses (§6). [config: `attack_vulnerability_mode`]
   - <status> DMG Reduction / Vulnerability (status damage)
   - Vulnerability statuses
   - DMG Taken Increase (Phoenix 4★)
   - Vulnerabilities multiply the attacker's bonuses, so without DMG Reduction they work as before. How the two meet isn't measured.
   - Damage taken can't drop below **25%** of the blow without bonuses.
   - "Effect" damage (fixed damage, e.g. Red Dragon, Fire Fox) skips the reductions. Red Dragon's is also `flat`: All DMG and Final DMG to Bosses don't raise it (measured in a chapter recording). Fire Fox and Raccoon still get those bonuses; not measured.
3. **Immunities**: an immunity to weapon attacks or to a status sets that damage to 1. "Damage to 1" statuses use up a stack.
4. **Block** absorbs first.
   - Statuses ignore Block if the dealer has "statuses ignore Block" (Rose's Impale).
5. **HP**.
   - If this would kill, the holder's `on_lethal` effects run first (§11).
   - **Bleed** (Holy Night Wolf Darkan): 80% of the HP you would lose now becomes Bleed instead, and is lost 3s later. Reductions and Block already counted, so they don't count again. [you, 2026-12-24]
   - The damage totals in the results count only what was actually taken off: no overkill.
6. **Waterdrop Cushion** refills the HP just lost: each stack heals 1% of max HP, up to full. [you]
   - It only works while you're below full HP. Damage Block soaks up never reaches it, unless something ignores Block (Rose).
   - A part-percent missing uses that part of a stack: missing 2.3% uses 2.3. [measured, 2027-01-01] [config: `refill_rounding: exact`]
   - It is a heal: heal effectiveness (1 + Healing Power − Heal Amount Reduction) scales each stack. At -60% a stack heals 0.4%; at -100% or worse it heals nothing and keeps its stacks. [you, 2026-12-14]
   - It doesn't fire `on_heal`. [reading]
   - It can't save you from a killing blow, so one hit bigger than your whole HP (and Block) still kills. [you]
7. `on_damage_dealt` for the source item. HP-threshold triggers ("When HP is below 30%") check now, after the cushion refilled. [reading]

---

## 8. Statuses

### 8.1 Applying stacks

1. **Immunity**: nothing lands.
2. **Stun only**: a resistance roll. Chance to stun = 100% × (1 − Stun Resistance). 80% resistance = 20% of stuns land. [you] A resisted Stun fires `on_status_resisted` (Yeti).
3. **Inflict bonuses**, added together, then × a pet multiplier:
   - <status> Inflict Increase (Stat Details)
   - tag blessings for the item's tags
   - "items inflict x% more" effects
   - pet multipliers ("Summoned Spiders inflict ×2 Poison": the hatched spiders, not the hatching itself. [you, in game 2027-01-01])
   - Effects marked "ignore inflict bonus" skip all of this. Gloves of Plague isn't one of them: with Primal Flame's Burn Inflict +50% it inflicts 3 Burn, not 2. [you, in game 2026-12-25]
4. **Resistance**: <status> Resistance + All Debuff Resist come off the inflict bonuses: stacks × (1 + inflict% − resist%) × the pet multiplier. Only for statuses with a resistance stat: Burn, Poison, Freeze. [measured in three arena recordings]
5. **Fractional stacks**: 1.5 per hit gives 2, 1, 2, 1…, rounding up first. [you] Each item keeps its own remainder.
6. **Timed or permanent**: timed stacks expire on their own; permanent ones stay until removed. Snowball Fight makes timed Burn and Freeze last longer.
7. `on_status_applied` fires for the inflicting item's side with the number of stacks.
   - "Every 100 Freeze" effects build up across hits, and the leftover carries over.
   - Stacks added by "increase the enemy's Poison stacks" (Mythic Nature's Ring at Berserk, Mythic Elderwood Bow's skill) count too, without inflict bonuses: with Belladonna's Tear they set off one big Poison hit. [you, for the ring, 2026-12-29; the same is assumed for the bow]
   - The item whose hit caused it is credited with the "helped" stacks shown in brackets in the results.
8. **Debuff reflect** (Trixie): part of a debuff given to the holder goes back to the inflicter. It's never reflected twice.
   - The holder's own resistance comes first (step 4), then the reflected part is taken from what's left: 10 Burn against 50% Debuff Resist lands as 5, and 20% of that, 1, goes back. [you, 2027-01-02]
   - The inflicter's own resistance doesn't lower what comes back. [UNVERIFIED]
- Flameheart's +3 Burn (`stacks_flat`) is added after Burn Inflict: 1 × 1.5 + 3 = 4.5 per hit, as on Primal Flame's card.

### 8.2 What each status does

| Status | Effect |
|---|---|
| **Burn** | When the holder is hit by a weapon (or skill), a **50% chance** to deal stacks × 0.1 × the **inflicter's** ATK. [you: both, 2026-12-31: "50% is certainly right"] One roll per hit for all stacks. Doesn't decay by itself; only timed stacks expire. |
| **Poison** | Every 2s on the global timer, deals stacks × 0.1 × the inflicter's ATK. [you] |
| **Spike** | When the holder is hit by a weapon, a **50% chance** to deal stacks × 0.1 × the **holder's** ATK to the attacker. [you: 0.1×] Ring of Chaotic Spikes (Mythic): each time the enemy takes Spike damage, from any item or from being hit, 50% chance for one more activation. The extra activation doesn't roll again, and both hits of a Spike crit doubled by Spiral Spear's Mythic get the chance. Two rings add up to 100%: one sure extra activation. [you] |
| **Vamp** | On the holder's weapon hits, a **50% chance** to heal stacks × 0.5% of the holder's max HP. [you] |
| **Regen** | Every 2s on the global timer, heals stacks × 0.5% of max HP. [you] |
| **Freeze** | Cooldown × (1 + stacks ÷ 100), items only, no cap. |
| **Stun** | Cooldowns stop for the duration. One instance at a time. |
| **Seal** | Disables one item for the duration. |
| **Invincible** | Takes no damage; enemy hits don't land. |
| **Heal Amount Reduction** | Like a stat: healing × (1 + heal bonus % − reduction %), never below 0. Can't be cleansed or stolen. |
| **Focus / Dodge** | +1% accuracy / +1% evasion per stack. |
| **Swift** | +1% haste per stack. |
| **Waterdrop Cushion** | While below full HP: 1 stack heals 1% of max HP × heal effectiveness, up to full (§7). Seiren's "100% of max HP" = 100 stacks. Gaining stacks while hurt heals at once. |
| **Bleed** | HP you lose later instead of now: 1 stack is 1% of max HP, lost 3s after the hit. Each hit has its own 3s. Every attempted heal removes Bleed worth 1.5x to 4x (by stars) of the whole heal, even the part that is wasted. A cleanse doesn't remove it. [you; the cleanse part is a reading] |
| **Evade** | Every weapon attack against the holder misses. |
| Counters (Scream, Wish, Charge, Divine Protection, …) | Only what the gear that uses them says. |

### 8.3 Status damage and status crits

- **Damage** = stacks × ratio × ATK (whose ATK: see the table), × (1 + <status> DMG% + All DMG% + Berserk DMG%), × crit, × Final DMG vs Bosses.
- **Crit chance** = the dealer's Crit Rate + the status's own crit chance + <status> Crit Rate − Crit Rate Reduction.
  - <status> Crit Rate is gained from Archwizard's Ring legendary: +3% per Burn that deals damage, with no cap. A crit Burn that Primal Flame deals twice counts once. [you, in game 2026-12-25]
  - At 100% or more, it always crits.
- **Crit damage** = Crit DMG + <status> Crit DMG + (<status> Crit DMG per Crit Rate × your Crit Rate and Burn Crit Rate together). Archwizard mythic: ×2 of that total, with no cap. [you, in game 2026-12-25] [config: `status_crit_dmg_per_rate_from: total`]
- **Crit repeat** (Primal Flame mythic): a crit status hit is dealt again as separate damage events, 0.02s apart (§5). Each event fires `on_status_damage`, except for effects marked `skip_crit_repeats` (Archwizard's Burn Crit Rate goes up once per Burn, not again for the repeat).
- **"Activates <status> N times"**: N separate activations, 0.02s apart, each with the stacks at that moment.
- The results show each status's damage as its own row with its % of your damage. Items show the stacks they applied, plus the stacks they helped apply in brackets.

### 8.4 Removing stacks

- **Cleanse**, **remove** and **steal** "N debuffs/buffs" take **N random stacks** across all the holder's removable statuses of that kind. [you] [config: `removal_unit: stacks`] A named status takes only that one.
  - **Divine Protection** isn't removable: buff removal (Crow Necklace) and steals leave it alone. Only damage uses it up. [the owner thinks so, 2026-12-30; not tested in game yet] [data: `removable: false` in `data/statuses.yaml`]
- **"Whichever of Focus or Dodge has more"** (Hunting Hawk, Eagle) picks the higher one when the effect fires.
- **Steal** moves the stacks to the stealer. Trixie's skill can turn a removal into a steal.
- **Consuming** stacks (paying a cost, e.g. "consumes Freeze") can be kept by Snowball Fight's chance.
- Each removal fires `on_status_removed`.

---

## 9. Healing and Block

- **Heal** = amount × (1 + Healing Power + Vamp Recovery for Vamp − Heal Amount Reduction), never below 0, capped at missing HP.
- Healing past max HP is **overheal**. `on_heal` passes it on as the event amount ("On Excess Heal").
  - The opponent can listen to your heals (Ice Reaper 4★ reacts to the enemy's heals, Regen ticks included). [reading]
- **Block gained** × (1 + Block Gain %). Block absorbs damage before HP and stays until used. "Remove Block" takes it away.
- **"Lose HP" from your own items** can't take you below 1 HP (`self_hp_loss_floor`). When there isn't enough HP for all of it, nothing is lost and what the HP buys doesn't happen either: no Haste from Berserk Potion, no Block from Infernal Shield or Price of the Pact. [config: `self_hp_loss_short`]

---

## 10. Berserk

These numbers are your observations; they aren't on the wiki.

- Starts at **20s** on the fight's clock, and at **15s in the Arena**. The clock on screen counts down from 30, so in a chapter it shows 10 then. [measured in two chapter recordings, 2027-01-01: the "Berserk!" banner at 9.96 and no stack at 10.06] [config: `berserk.start_seconds`, `modes.arena.berserk_start_seconds`]
- **Stack 1**: +25% DMG, +25% haste.
- **Each stack after that, every whole second**: +5% DMG, +5% haste, +5% accuracy.
- **In chapters only enemies berserk.** [you] Both sides berserk in PvP. A chapter fight against a player starts when the clock shows 10 like other chapter fights (not confirmed in game).
- Enemies with **Short Time Limit** never berserk. Typed-in enemies have a **Berserk** checkbox (on by default).
- **Gauntlet**: Berserk runs on the whole battle's clock. It starts 10s into the battle there (config `modes.gauntlet.berserk_start_seconds`; no recording yet, and with a 60s clock showing 10 it would be 50s in). An enemy entering after that gets stack 1 at once, then +1 every whole second. [you]
- `on_berserk` fires once per fight, when the first fighter enters it.

---

## 11. Death and the killing blow

- A fighter at 0 HP **stops acting immediately**: the first killing blow wins. [you] [config: `death_timing: immediate`]
- With `death_timing: end_of_tick` instead, both finish the tick, and if both die, a seeded coin flip decides. [config: `mutual_kill_winner: random`]
- **Spike 1 HP bug** (a real game bug, simulated): when a weapon hit would kill a fighter who has Spike, their Spike still activates against the attacker first. If that Spike damage kills the attacker, the Spike holder survives on **1 HP** and wins. If the Spike doesn't kill the attacker, the holder dies as normal. It works both ways: you, or an enemy, can be the Spike holder. [you]
- **Before a killing blow lands**, the holder's `on_lethal` effects run. The blow is avoided if:
  - the holder is Invincible afterwards (Celestial Shield; the Block the blow went through stays [you, 2026-12-28]), or
  - the enemy died during those effects, or
  - `prevent_lethal` pays stacks of a status: it dodges the blow, or takes 1 damage from it instead. The cost grows each time it's used.
  - The order is **Celestial Shield, then paying Spike to survive (Spiral Spear), then Raven's dodge**. Each is only used if nothing before it saved the holder. (Official notes 1.39.0. [you] heard the same about the dodge on 2026-12-24 but haven't seen it, so the battle warns about it.)
  - Raven's "Call it Survival Instinct" pays Focus and dodges **any** killing blow, not only weapon hits. [you] It's a dodge like any other: no damage, no Block used up, no on-hit effects, and an evaded hit counts as a Successful Evasion. [you, 2026-12-27]
  - Spiral Spear turns the blow into 1 damage: the hit lands and sets off its on-hit effects. The rest of the blow uses up no Block. [you, 2026-12-27]
  - **Echo** (Banshee's Hairpin) is extra Scream at the start of the battle: 30% of what was charged last round, 60% from 4★. The Battle page has a "Last Scream" box for what was charged last round. [you, 2026-12-24]
  - **Deathrattle's Echoing Pain goes last**: only if nothing else saved the holder, right before death. (Official notes 1.46.0.) When two of them that keep their charge (Banshee's Hairpin) kill each other, each goes off once. [UNVERIFIED: who falls first]
- **When the time limit defeats you**, Echoing Pain still goes off, and you win if it kills the enemy. (Official notes 1.33.0.) Not in PvP, where HP % decides the winner.
- **Execute** effects kill outright, ignoring Block, when their condition holds.
  - **Parting Rose** against an enemy who is Invincible, or whose Celestial Shield hasn't gone off yet: the enemy counts as being at 100% HP, so it takes more than 1000 Spike, or 600 with the Mythic blessing. After the Invincible it goes by their HP % again. [you, 2026-12-30] [config: `invincible_counts_as_full_hp`]

---

## 12. Enemies

### 12.1 Simple enemies

- **Stats**: HP, ATK (only used for the statuses the enemy inflicts), Block, DMG Reduction, Boss.
- **Attacks** (damage, cooldown, accuracy, hits, crit), each attacking on its cooldown like an item.
- **Starting statuses**, plus resistances, vulnerabilities and immunities.
- **Traits** (Regen, Stun Attacks, …) are descriptions only: not simulated yet. Short Time Limit (no Berserk) is the exception.

### 12.2 Full-build enemies

- The enemy is a whole build, built **exactly like you**: its own profile and bag.
  - **Profile**: base stats, heroes with stars, blessings and links, gear with rarities, pets with stars, owned auras.
  - **Bag**: items, gear, bag shape, enhanced cells.
- All your mechanics run for it, on the enemy side: hero skills, gear skills, pets, calculated stats, everything.
- HP, ATK, Block and attacks come from the build. Resistances, immunities and starting statuses typed in for the enemy still add on top.
- **How to make one:** in the Battle page's Opponent box, pick a saved build, a copy of yours, or a build code. You can also edit the enemy's build: the bag has a red outline while you do.
- The enemy build is saved inside my build's file.
- **Monster items** (made in the Item editor or the Monster builder) can carry anything a player's items and gear can: stats, shape, any ability, and a gear-style skill (timer or Skill Gauge) that "On Skill Hit" abilities fire on. It's a sandbox, so a "monster" is simply a build without gear.

### 12.3 Monster or player

- **Kind**: unless you set it, an enemy is a player when its build has player items (shop items or gear), and a monster otherwise. Setting a monster while it has player items shows a yellow warning (and no ×20).
- **Enemy is a monster**: chapter rules. Only the enemy berserks.
- **Enemy is a player**: PvP rules. [you]
  - Both sides' base HP and Block are **×20**. [config: `pvp.hp_block_multiplier`]
  - Both sides berserk. [config: `berserk.sides.pvp`]
  - "Final DMG dealt in PvP" (Judicator's Blade aura) applies.
  - When time runs out, the higher remaining HP % wins; if that's equal, the higher Block for its max HP. [you] [config: `pvp.timeout_checks`]
- Anything that scales with max HP (Block gains, heals, "lose x% HP") scales with the ×20 HP. [reading]
- Damage from "x% of current Block" (Plate Helmet, Mithril Helmet, Courage to Protect All) uses the Block of the arena fight, ×20 included, but the percentage is divided by 20 there: 15% reads 0.7%. The two cancel out, so stacking Block adds as much DMG as in a chapter. [you, 2026-12-30: "it certainly uses the in arena block"; seen in game, 2026-12-31: Plate Helmet's and Divine Smite's cards during a fight] [config: `pvp.block_dmg_pct_divisor`]

### 12.4 Rules that apply to both kinds

- An enemy marked as a boss gets your Final DMG vs Bosses.
- Berserk follows §10.

---

## 13. Battle modes

| Mode | Fights | Time limit | Bosses |
|---|---|---|---|
| **Stage** | 1 | 30s | Only if marked as one |
| **Gauntlet** | 4 | 60s for the whole run | Fight 4 |
| **Boss Rush** | 1 | 30s, fixed | Every enemy |
| **Arena** | 1 | 30s, fixed | Never |
| **Raid** | 1 | 15s, fixed | The raid boss |
| **Sandbox** (Testing) | 1 | 30s, can be changed | Only if marked as one |
| **Target dummy** (Testing) | 1 | 30s, can be changed | Never |

Raids have no pets (config `modes.raid.pets`): an equipped pet does nothing there and its items aren't in the bag. [you]

Gauntlet notes:

- HP, cooldowns, statuses and everything else carry over between fights. [you]
- Berserk runs on the battle clock (§10).

Other modes:

- **Boss Rush**: one fight like a stage, because there are shop breaks between its bosses. Which chapters: config `chapters.boss_rush`. [you]
- **Arena**: always PvP (§12.3), even against an enemy set to "a monster" (with a warning). Berserk starts at 15s for both sides. Death wins; at the time limit, the PvP checks decide. [you]
- **Raid**: when time runs out you're defeated, even while Invincible. What counts is the damage dealt. [you] The boss, Sealed Manticore, makes 40 hits in 15s, as in the raid recordings it's based on. The claws' hits land at the times seen in the recordings (`schedule` in data/enemies.yaml: 19 for Rampaging Claw, 13 for Chilling Claw, Powerful Attacks included), so the wings and torches set nothing off on their own. The hits of the claws' fast bursts (at 3.5s, 6.2s and 10.5s) always hit, whatever your Evasion (`always_hits`, measured: 0 of 124 missed in fourteen raids); evading every attack, like Raven's opening evade, still works. Freeze and Stun on the boss still delay them. Each weapon has a cast time (`cast_s`: 0.4s, 0.45s, heart 0.8s), an assumption worked out from the recordings: an attack lands that long after it starts, and a Seal in between doesn't stop it. The Battle page shows it when the weapon is selected. Hits take a share of your max HP: Rampaging Claw 1% (Powerful Attack 4%), Chilling Claw 1.5% (Powerful Attack 5.5%), and at 12s the heart attacks, hitting once for 10%, then 7 times for 2% each.
- **Target dummy**: never attacks and can't be beaten; the result is damage and damage per second.
- **Endless Tower** and **Double Up** can't be fought yet: their monsters aren't entered.
- **Chapters**: a chapter's real monsters aren't used yet either, so a stand-in is fought.
- **Monte Carlo** runs the same battle many times with different seeds. All randomness comes from one seeded generator, so a seed always gives the same battle.

---

## 14. Triggers: how effects fire

- **Item events**: on_hit, on_weapon_hit, on_skill_hit, on_attack, on_activation, on_crit, on_skill_activation, on_stun, on_heal, … Which items' events an effect listens to:
  - **self**: this item
  - **dots**: items under this item's dots
  - **any**: any of my items
  - Defaults: "On [dot] Weapon Hit" = dots, everything else = self.
  - A filter can narrow it further (e.g. only Spirit weapons, or only the **fastest** / **strongest** weapon at that moment). [reading: fastest = shortest current cooldown, haste included; strongest = highest damage per attack]
- **Fighter events**: on_attacked, on_dodge, before_attacked, on_block_gained, on_berserk, on_lethal, on_status_damage, on_status_removed, on_status_resisted, on_self_hp_loss. An effect can listen to the **opponent's** events instead (`listen: enemy`).
- **Conditions** checked when the effect would fire:
  - has Block
  - has / lacks a status, or at least N stacks
  - HP above / below x%
  - "Spike over 10× the enemy's HP %"
  - "Focus + Dodge ≥ 30 in total"
- **Chances**: each effect rolls on its own. Effects sharing a `roll_group` share one roll ("25% chance to gain 1 Spike, and Haste +5%").
- **Limits**:
  - "N times per battle"
  - at most one `on_dodge` fire per tick
  - `cooldown_s`: after firing, not again for that long. Agile Movement's +10% DMG for 2s comes at most once a second (so +20% at most), Winged Boots' Swift once per 0.15s. From two raid recordings.
  - **internal cooldowns** ("can activate every 3s")
  - "every N stacks" thresholds
- **Passive per-stack bonuses** ("+2% DMG per Burn stack on the enemy", Phoenix's per-Burn debuffs) are worked out live at each hit, with their caps.
- **Readings I'm not sure of** are stored on the effect as an `assumption` and shown as a warning in every battle where that effect is active, so none are silent.

---

## 15. Pets

- Pets ignore Haste and Freeze: their timers are fixed. [you]
- Values shown in game include your unlocked stars. Star lines always **add** to the skill's numbers. [you]
- Each pet's skill is entered per star tier in `data/pets.yaml` (each pet's `star_effects` and effects). Activation cost changes from stars are applied.
- **Venomous Spider's big spiders add up** (owner, 2026-12-24): the Hefty Egg Sack's Large Venomous Spider lasts across chapters and stays hatched. The ones from earlier rounds start the fight hatched, with the pet's star bonuses; this round's sack comes on top. Switching the pet off only takes out this round's sacks. More than the round number, or more than 8, only gets a warning.
- **Open readings, each shown as a warning in battle:**
  - Pet attacks can crit. [you] Pet ATK hits (Raccoon, Golem, Polar Bear, Wolf Captain, Yeti's counter):
    - crit with **your Crit Rate** + the pet's own bonus (Raccoon / Polar Bear 4★: +50%) and **your Crit DMG**, like a normal weapon hit [you]
    - count as weapon damage against the enemy's reductions
    - get All DMG only
  - Fixed % of max HP hits (Red Dragon, Fire Fox, Raccoon's 2★ part) don't crit. [reading]
  - White Wolf Captain's 3-hit attack runs for the whole battle, every 3s. [you] The first one is at 3s. [reading]
  - Raccoon's 2★ "+10% of enemy max HP" is a separate fixed-damage hit.
  - Seiren: "healed amount" = the overheal. "When entering Berserk" = when the fight's Berserk starts.
  - Ice Reaper 5★ "activates once more" adds the Healing Reduction and 15 Freeze again (stacking).
  - Hunting Hawk 5★: the steal happens after the removal.
  - Jellyfish: "On Attacked" = being hit by a weapon (misses don't count).
  - Flora 5★: "HP Heal effect +30%" = Healing Power +30%.
  - Tiger: "All Weapon DMG" = Attack DMG Increase. Its 5★ Item Haste goes to all items.
  - Yeti: any resisted Stun counts, not only during the immunity.
  - Brown Wolf: "strongest weapon" and Phoenix: "fastest weapon" (§14).

---

## 16. Settings in config.yaml not yet checked in game

Each of these is a guess you can change in `data/config.yaml`:

- **Tick length** is 0.02s (measured hit spacing on Primal Flame; other items not yet).
- **All DMG** adds to type DMG: 1 + type + all (measured in raid recordings, 2026-12-26).
- **Who acts first inside a tick**: your side (`side_order: player_first`). With immediate deaths this decides close fights.
- **The 50% chance** of Spike and Vamp per weapon hit comes from the wiki (`data/statuses.yaml`), not from you.
- **Your own "Lose HP"** doesn't happen when there isn't enough HP for it (measured in one recording, 2027-01-02).
- **Waterdrop Cushion**: a part-percent missing uses that part of a stack (`refill_rounding: exact`; measured, 2027-01-01).
- **Bleed**: your own "Lose HP" becomes Bleed too.
- **Berserk in a chapter fight against a player**: when the clock shows 10, like other chapter fights.
- **Berserk in the Gauntlet**: 10s into the 60s battle. A recording would show whether it really waits until the clock shows 10.
- **Hits based on your max HP** (the raid boss) ignore your DMG Reduction (`max_hp_hits_ignore_reduction: true`). From two raid recordings.
- **Tag blessings** (`tag_bonuses_in_stat_details: false`). These are blessings that boost items with a tag, e.g. "[Sword] DMG +x%" or "[Fire] Magic DMG +x%", as opposed to plain stat blessings like "All DMG +x%". My guess is they **don't** show on the Stat Details screen, so the simulator adds them to each matching item. If they do show there, set this to `true`, so they aren't counted twice.

Confirmed and moved out of this list on 2026-10-16: Stun doesn't pause gear skills; re-stuns refresh to the longer duration; Waterdrop Cushion refills HP after Block.

## Optimize page

- Improves the build you have open for the mode you're in. Each mode has its own aim: [you]

| Mode | Plays against | What's better |
|---|---|---|
| Arena | The saved builds you tick, as players, always by Arena rules | A higher match score |
| Chapters, Sandbox | The enemy picked on the Battle page, by that fight's rules | A higher match score, without the shield part. In a Gauntlet, enemies never reached count as full HP |
| Raid | The raid boss, 15s | More damage. Shop items are left out and never added; starting equipment is swapped |
| Target dummy | The dummy, for the time limit | More damage |
| Endless Tower, Double Up | Nothing yet: their monsters aren't entered | |

- **Damage score** = % more damage than the starting build (0 = the same). The search then only looks for more of my main damage, never for answers to what the enemy does.
- One run is kept at a time: its results show in the mode it was made for.
- The rest of this section describes the Arena, where not said otherwise.
- **Match score** = my HP % left − opponent HP % left, + `shield weight` (default 50) if my once-per-battle killing-blow save (Celestial Shield) is still unused at the end, − the same if the opponent's is. A build's score is the mean over opponents (each counts the same) of the mean over seeds.
- **Opponents**: picked from the saved builds. If one of them is the Battle page's enemy build (same name), the Battle page's version is used, edits included; otherwise the saved file. Each opponent's calculated stats are shown next to it, and results say when they're out of date.
- **Diagnosis**: every build tried gets one from its battles: where my damage comes from (items and statuses), the worst matchup and what hurts me there (enemy statuses or weapon hits), and the shop items doing the least (damage + healing + Block + status / removed stacks × 0.1x ATK; items that boost other items are never "least").
- **Search**: simulated annealing with targeted changes. Item swaps (on by default, within the value budget) take out the item doing the least and put in one whose effects fit an idea: when losing, a counter to the worst matchup's main threat (buff removal vs Spike, Block / damage reduction / Dodge vs weapon hits, Cleanse vs Burn / Poison, healing); otherwise more of my main damage source (the same status, its boosts and triggers, or weapon boosts; a build that steals buffs also counts buff removal). The new item goes where its dots link with the most items. Moves, swaps, rotations and "re-place an item at its best-linked spot" refine the layout in between. An item whose replacement fails twice is left alone. Gear and starting equipment are moved but never replaced; shop-only items aren't offered. A change is kept if the score drops by no more than the temperature, which shrinks to 0 over the run. Every build plays the same seeds against every opponent.
- **Placement table** (2026-12-29, a player's idea): what each dot connection is worth is learned from fights between thousands of random arrangements of bags (`data/placement_table.yaml`, made by `npm run train-placement`; plain statistics, no AI). The table in use learned from bags that were half random and half the simulator's strong builds (`data/strong_builds.yaml`), with a strong build as the opponent in the fights to win; the next training takes mostly builds people play (`data/real_builds.yaml`). There's one table for dealing damage and one for beating an opponent. A search compares thousands of arrangements of the same items by the table, without a fight, and fights with the best 8. A new or moved item also goes where the table says it's worth the most. On bags it hadn't seen, half strong builds' and half random, the same number of builds gave a typical 16% more damage than before (40 bags, better in 36, worse in 2), and against strong opponents a match score 10 points higher (23 bags, better in 16, worse in 5).
- **Trying out the bag** (2026-12-31, the owner's worry that weapon links would count more "even if burn is a majority"): the table has one number per connection, whatever else is in the bag. Checked on 1,080 real builds' bags per goal: for damage it orders Burn bags as well as weapon bags (rank correlation 0.72 and 0.75), but against an opponent it does far worse on Burn, Poison and Spike bags (0.13, 0.05, 0.14) than on weapon bags (0.33). Learning again from real builds, or a table per main damage source, didn't help on builds the training hadn't seen. What does: a search first fights with up to 64 different arrangements of this very bag, 4 fights each, and corrects the table's numbers by them (ridge regression from the table), then again after each of three rounds of best arrangements. With the same number of builds tried that gave 11% more damage on average (21 real builds' bags, better in 16, worse in none; on 15 others with Burn, Poison or Spike, better in 11, worse in 1) and 1.8 more match score against opponents (14 bags, better in 4, worse in 2). A search too short to spare the fights skips it.
- **Alternatives**: another item change tries a different item for an existing one: it must still match what the neighbouring items' dots look for (a Spell under Witch's Mirror and a staff stays a Spell) and still do what the old item did to the items under its own dots (an alternative to a spell-activating staff also activates Spells). Items sharing tags and roles with the old one are preferred.
- **Skin quests** (option "Keep skin quests", on by default): the quest of an equipped skin that the starting build meets is kept — builds that would break it aren't tried (Dream Eater's 30 Creature value, Rose's 90% filled bag, items to own). Quests that need rounds or the shop (Raven's 300 Focus, Venom's 150 Sword hits, Rebecca's designated slots …) can't be checked in one battle: a note says so and the layout's "quest done" tick decides. In every battle, a skin skill whose quest the bag doesn't meet is off.
- **Output**: every build tried (change and why it was tried, score, win rate, shield kept, value, kept or not), the best build's bag, full stats and diagnosis, a table of means against each opponent (start → shown build), the distribution of match scores, and the score of every build in order. "Use this build" puts it in the Battle page unsaved.

## Optimizer rules

- Rotations that give the same shape (1×1 items, symmetric items and gear) aren't tried.
- Layout-only moves (move, rotate, swap, re-place) are only tried if the layout keeps all its dot links. A build with fewer links is only kept when it scores strictly better, and between equal scores the better-linked build wins.
- Starting equipment can be swapped for another unlocked piece or one more brought, within Supply Ability (the weakest piece goes; pieces that fit the build's diagnosis are preferred). It doesn't count toward the coin value.
- The Optimize page keeps its run and results while you switch tabs.
- **Balance matchups** (on by default): the search maximises the mean over opponents of balanced(matchup score), where balanced(s) = s for s ≤ 0 and 50·ln(1 + s/50) above 0. Winning a won matchup by more counts less and less, so value moves toward the matchups I lose. Targeted swaps also aim at the worst matchup first whenever any matchup is lost. The plain mean is still shown as "score".
- **Editing in the Optimize page**: the shown build's bag can be edited (click an item for its stats, drag or arrow keys to move, space to rotate, Delete to remove; no adding). "Test score" scores the edited build on the same opponents, seeds and options as the run and adds it to the list; "Rerun from this build" starts a new optimization from it.
- **Idle items** (an item doing nothing where it sits: every effect needs dots and none reach a matching item, and it has no attack, e.g. Golden Pig with no Tool under its dots; or no battle effect at all) get fixed with one or two moves: put it where its dots reach what it needs, or, if one item is in the way of such a spot, move that item elsewhere too. Dot links never drop. During the search this is the most likely change while an idle item exists; after the search, the clean-up gives every idle item a turn (fix, or drop if nothing works), each fix scored and kept unless it costs more than 1 point.
- **Shake up when stuck** (off by default): after N builds without a better best, several changes are made at once starting from the best build and the result is kept even if it scores worse, then the search goes on from there. Each time it's stuck again the jump grows by one change; it goes back to the set size when the best improves. For long runs that settle on a good build too early.
- **Several search seeds**: the search can run with seeds N, N+1 … in one list (a Run column says which). Chained: each run starts from the best build so far (seed 1's best feeds seed 2 …). Separate: every run starts from my build.
- "Opponents use my base stats × N": every opponent gets my HP, ATK and Block times N (1 = the same as me) and my Stat Details (its hero, gear, pets, skins and bag stay its own), for a fair test of the builds themselves.
- The value budget follows the current build's value until it's set by hand ("reset" goes back to following it). If no allowed change can be found, the run stops early and says why.


## All settings today

Every rule setting in `data/config.yaml` with its value. A test fails when this table is out of date: change the text about the rule first, then run `npm run docs-rules`.

<!-- rules table: made by npm run docs-rules -->

| Setting | Value |
|---|---|
| `timing.tick_seconds` | `0.02` |
| `timing.min_cooldown_seconds` | none |
| `timing.hit_queue_seconds` | `0.02` |
| `timing.recast_seconds` | `0.2` |
| `timing.spell_chain_seconds` | `0.2` |
| `timing.status_timer_seconds` | `2` |
| `timing.trigger_rate_limits.on_dodge` | `1` |
| `timing.side_order` | `player_first` |
| `combat.hit_chance_floor_pct` | `25` |
| `combat.hit_chance_cap_pct` | `100` |
| `combat.crit_rate_cap_pct` | none |
| `combat.default_crit_damage_pct` | `100` |
| `combat.status_crit_rate_cap_pct` | none |
| `combat.status_crit_dmg_per_rate_from` | `total` |
| `combat.status_crit_dmg_per_rate_cap_pct` | none |
| `combat.damage_taken_floor_pct` | `25` |
| `combat.max_hp_hits_ignore_reduction` | `true` |
| `combat.all_dmg_mode` | `additive` |
| `combat.dmg_reduction_mode` | `additive` |
| `combat.attack_vulnerability_mode` | `additive` |
| `combat.spell_chain_returns` | `false` |
| `combat.refund_carries_over` | `true` |
| `combat.chance_to_attack_rolls` | `per_attack` |
| `combat.additional_damage_gets_final_multiplier` | `true` |
| `combat.self_hp_loss_floor` | `1` |
| `combat.self_hp_loss_short` | `skip` |
| `combat.death_timing` | `immediate` |
| `combat.mutual_kill_winner` | `random` |
| `combat.max_chain_depth` | `400` |
| `combat.recast.chain` | `true` |
| `combat.recast.status_reading_once_per_tick` | `true` |
| `combat.recast.status_reading_actions` | `[remove_status,steal_status,cleanse,trigger_status,multiply_status]` |
| `combat.recast.max_per_tick` | `50` |
| `combat.stun_resistance_mode` | `multiply` |
| `combat.stun_reapply` | `longest` |
| `combat.stun_pauses_gear_skills` | `false` |
| `combat.seal_gear_skill` | `pauses` |
| `combat.hp_below_waits_for_unseal` | `true` |
| `combat.refill_rounding` | `exact` |
| `combat.heal_clears_delayed` | `full_amount` |
| `combat.removal_unit` | `stacks` |
| `combat.invincible_counts_as_full_hp` | `true` |
| `combat.skill_hits_are_weapon_hits` | `true` |
| `combat.skill_damage_gets_attack_dmg` | `true` |
| `multi_fight.carry_cooldowns` | `true` |
| `multi_fight.berserk_per_fight` | `false` |
| `pvp.hp_block_multiplier` | `20` |
| `pvp.block_dmg_pct_divisor` | `20` |
| `pvp.timeout_checks` | `[hp_pct,block_ratio]` |
| `berserk.start_seconds` | `20` |
| `berserk.interval_seconds` | `1` |
| `berserk.first_stack.dmg_pct` | `25` |
| `berserk.first_stack.haste_pct` | `25` |
| `berserk.first_stack.accuracy_pct` | `0` |
| `berserk.per_stack.dmg_pct` | `5` |
| `berserk.per_stack.haste_pct` | `5` |
| `berserk.per_stack.accuracy_pct` | `5` |
| `berserk.sides.chapter` | `enemy` |
| `berserk.sides.pvp` | `both` |
| `modes.stage.fight_seconds` | `30` |
| `modes.stage.fights` | `1` |
| `modes.gauntlet.total_seconds` | `60` |
| `modes.gauntlet.fights` | `4` |
| `modes.gauntlet.boss_fights` | `[4]` |
| `modes.gauntlet.berserk_start_seconds` | `10` |
| `modes.boss_rush.fight_seconds` | `30` |
| `modes.boss_rush.fights` | `1` |
| `modes.boss_rush.boss_fights` | `[1]` |
| `modes.boss_rush.fixed_time` | `true` |
| `modes.arena.fight_seconds` | `30` |
| `modes.arena.fights` | `1` |
| `modes.arena.fixed_time` | `true` |
| `modes.arena.pvp` | `true` |
| `modes.arena.timeout_winner` | `hp_pct` |
| `modes.arena.berserk_start_seconds` | `15` |
| `modes.raid.fight_seconds` | `15` |
| `modes.raid.fights` | `1` |
| `modes.raid.fixed_time` | `true` |
| `modes.raid.timeout_kills` | `true` |
| `modes.raid.score` | `damage` |
| `modes.raid.shop_items` | `false` |
| `modes.raid.pets` | `false` |
| `modes.sandbox.fight_seconds` | `30` |
| `modes.sandbox.fights` | `1` |
| `modes.target_dummy.fight_seconds` | `30` |
| `modes.target_dummy.fights` | `1` |
| `modes.target_dummy.score` | `damage` |
| `modes.endless_tower.fight_seconds` | `30` |
| `modes.endless_tower.fights` | `1` |
| `modes.endless_tower.later` | `true` |
| `modes.double_up.fight_seconds` | `30` |
| `modes.double_up.fights` | `1` |
| `modes.double_up.later` | `true` |
| `chapters.count` | `225` |
| `chapters.enemies` | `12` |
| `chapters.line_length` | `4` |
| `chapters.boss_rush.chapters` | `[6]` |
| `chapters.boss_rush.every` | `5` |
| `chapters.boss_rush.from` | `10` |
| `chapters.boss_enemies` | `5` |
| `chapters.intro.chapters` | `[1]` |
| `chapters.intro.enemies` | `6` |
| `chapters.intro.line_length` | `3` |
| `chapters.cycles` | `[{from:10,to:150,length:25},{from:151,to:225,length:25}]` |
| `endless_tower.waves` | `100` |
| `endless_tower.line_length` | `4` |
| `endless_tower.lines` | `7` |
| `endless_tower.stat_growth_pct` | `30` |
| `endless_tower.stat_growth` | `compound` |
| `endless_tower.heroes` | `2` |
| `double_up.lines` | `3` |
| `double_up.line_length` | `4` |
| `double_up.line_monsters` | `[1,2,1]` |
| `double_up.heroes` | `2` |
| `dual_hero.supply_ability` | `average` |
| `dual_hero.supply_classes` | `both` |
| `dual_hero.pet_activation_points` | `5` |
| `dual_hero.skins_per_hero` | `1` |
| `dual_hero.exclusive_items_in_shop` | `either` |
| `dual_hero.same_class` | `false` |
| `dual_hero.link_slot_stars.main` | `4` |
| `dual_hero.link_slot_stars.partner` | `8` |

<!-- end of rules table -->
