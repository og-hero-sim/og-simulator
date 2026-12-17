# Monster codes (format 1)

A monster (its name, combat power, HP, starting Block and every item in its bag) is built on the **Developer → Monster builder** page and copied as one line of text. This is how that
text is built, so a code can be read by hand or by another tool. Code: `src/engine/saves/monsterCode.ts`.

## Goals

- **Paste-safe.** Same 85 characters as build codes (letters, digits, `!"#$%&'()+,-./;<=?[]^{}`): nothing Discord
  turns into formatting, no spaces.
- **Versioned.** A format-version byte at the start.
- **Extensible.** Every field is tagged and length-prefixed. A reader skips any tag it doesn't know, so new fields never
  break old readers, and old codes always read in new ones.
- **No ceilings.** All numbers are variable-length, so item ids, custom item numbers and counts can grow forever.
  10,000 items still fit in 2 bytes.
- **Custom items and effects.** A code can describe items and abilities that aren't in the simulator's data yet.
- **Checked.** A CRC-32 at the end catches a wrong, missing or extra character.

## Layers

```
text   = "M" + base85(bytes)
bytes  = version (1 byte)  records…  crc32 (4 bytes, big-endian, over version + records)
record = tag (varint)  length (varint)  payload (length bytes)
```

**Base 85.** Every 4 bytes become 5 characters: a big-endian 32-bit number written in base 85, most significant digit
first, with digit `d` being `CODE_ALPHABET[d]` (`0-9A-Za-z` then the symbols above, in that order). A final group of
*n* < 4 bytes is padded with zeros, encoded, and only its first *n* + 1 characters kept. To read it back, pad with the
last character (`}`, digit 84) and keep *n* bytes. This is how Ascii85 works, with a different alphabet.

**Varint.** Unsigned LEB128: 7 bits per byte, low bits first, top bit set on every byte but the last.
`300` → `AC 02`.

**Signed (zigzag).** 0, -1, 1, -2, 2 … become 0, 1, 2, 3, 4 …, then a varint.

**Number.** Two varints: decimal places *d*, then the zigzag whole number *m*. The value is *m* / 10^*d*.
`1.5` → `01 1E` (d = 1, m = 15). `12,500,000` → `00` + zigzag(12500000). Big HP values stay exact.

**String reference** (item ids, tags, ability names). One varint *v*:
- *v* even: entry *v* / 2 of `CODE_TABLE` (`src/engine/saves/codeTable.ts`, the build codes' append-only list of
  every game id and field name).
- *v* odd: (*v* - 1) / 2 bytes of UTF-8 follow, the string in full. Anything not in the table (a brand-new item) is
  written this way, so a code never depends on the table being up to date.

**Text** (names, item descriptions): the payload is the UTF-8 bytes, nothing else.

**Value** (abilities and any extra stat): a varint type, then:
`0` null · `1` false · `2` true · `3` number · `4` string reference ·
`5` list (varint count, then values) · `6` object (varint count, then string-reference key + value pairs).
Abilities use the simulator's item-effect format (`src/engine/model/effects.ts`), so a new trigger, action or
parameter is just a new string: no format change needed.

## Monster records (top level)

| Tag | Field | Payload |
|----:|-------|---------|
| 1 | name | text |
| 2 | grade | varint: 0 normal, 1 elite, 2 boss |
| 3 | combat power | number |
| 4 | HP | number |
| 5 | starting Block | number (left out = none) |
| 6 | bag size | varint width, varint height (left out = 6 × 5, the size of every enemy bag) |
| 7 | notes | text |
| 8 | custom item | item records (below); the first one is custom item 0, the next 1, … |
| 9 | placed item | placement records (below); one per item in the bag |

## Custom item records (inside tag 8)

| Tag | Field | Payload |
|----:|-------|---------|
| 1 | name | text |
| 2 | rarity | varint: 0 common, 1 uncommon, 2 rare, 3 epic, 4 legendary, 5 mythic |
| 3 | shape | varint count, then x, y (zigzag) per cell, relative to the top-left cell, unturned |
| 4 | item dots | same as shape |
| 5 | weapon damage | number, the flat number the game shows |
| 6 | cooldown (s) | number |
| 7 | accuracy % | number |
| 8 | crit chance % | number |
| 9 | hits per attack | varint |
| 10 | tag | string reference (repeat the record for each tag) |
| 11 | description | text, as the game writes it |
| 12 | abilities | value (a list of item effects) |
| 13 | copied from | string reference (the game item it started as) |
| 14 | extra stat | string reference (stat id) + value: room for stats nobody has thought of yet |

## Placement records (inside tag 9)

| Tag | Field | Payload |
|----:|-------|---------|
| 1 | game item | string reference (an item id such as `torch` or `junk`) |
| 2 | custom item | varint: which custom item (0 = the first tag-8 record) |
| 3 | x | zigzag: column of the turned item's top-left cell (0 = A) |
| 4 | y | zigzag: row (0 = row 1) |
| 5 | rotation | varint: quarter turns clockwise (0–3; left out = 0) |
| 6 | cells | varint bit mask: bit *i* set = bag cell *i* is covered, *i* = y × width + x (6 × 5 bag: 0 = A1 … 29 = F5) |

The cells are written as well as x, y and rotation so a code still says exactly where an item sat if that item's shape
is corrected later. The page lists them as A1 … F5 (columns A–F, rows 1–5).

## Rules for changing the format

- Never change what an existing tag means or how it's read. New field → new tag number.
- Tags only ever get added to the tables above, and enum lists (grades, rarities) are only ever appended to.
- Bump the version byte only for a change old readers must know about. Readers accept any version: a newer one is
  read as far as possible, with a note that parts may be missing.
- `CODE_TABLE` is append-only (shared with build codes).

## Worked example

A monster named "Mantis" with one Junk at A1:

```
01                          version 1
01 06 4D 61 6E 74 69 73     tag 1 (name), 6 bytes, "Mantis"
09 07                       tag 9 (placed item), 7 bytes:
   01 02 <junk ref>           tag 1 game item, 2 bytes, string reference to "junk" (table entry × 2, as a varint)
   03 01 00                   tag 3 x = 0
   ...                        tag 4 y, tag 6 cells = 1 (bit 0: A1)
xx xx xx xx                 CRC-32 of everything above
```

then base 85 with an "M" in front.
