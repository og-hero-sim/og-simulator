# OG Backpack Simulator

**Open it here: https://og-hero-sim.github.io/og-simulator/** (nothing to install, it runs in your browser)

A backpack and battle simulator for *Overgeared Hero: Merge RPG*. Enter your account once (stats, heroes,
blessings, pets, skins, auras), pick a mode in the sidebar, build bags on its Build page, and test them on its Battle page against
monsters or your other builds before you spend coins in the game. The Puzzle page has a daily arena puzzle per league, a daily random puzzle,
and the best build found for every league. The Tutorial button walks you through every part.

## Your saves

- Everything you enter (your account and your saved builds) is kept **in your browser** on this site. Nothing is uploaded.
- **Export account** (in the sidebar) downloads one `.zip` with your account and every build. **Import account** brings it back
  on any browser or computer. Export now and then: clearing your browser data would delete your saves.
- The site always runs the latest version, and newer versions always load older saves.

## Credits

Fan-made tool, not made or endorsed by 5minlab. Images in `data/assets/` come from the official
[Overgeared Hero fan kit](https://drive.google.com/drive/folders/1OLMN2pthBWoV1nPhiGF7UxosAlvDFBHc) and are used under its
[Fan Kit User Guide](https://docs.google.com/document/d/1BW45cSiedbb-IzgzyjLX7thsz4a4w8sJ-dSJrCk7kyg/edit): non-commercial
use only (no ads, no selling), with the credit line below shown on the site.

© 5minlab Corp. All rights reserved.

## For developers

The full design is in [SPEC.md](SPEC.md), and how a battle runs is in [docs/combat-mechanics.md](docs/combat-mechanics.md).
**Update both in the same change** as a rule, a mode, the save format or the folders: `npm test` compares them with the code.
Game data lives in `data/` (see `docs/wiki-data/README.md`).

```bash
npm install
npm run dev
```

Then open http://127.0.0.1:5173. Locally, saves are files in the project instead of browser storage: the account
is `profile/profile.yaml`, builds are `layouts/<name>.yaml`, and item editor changes go
straight into `data/<category>.yaml` (on the hosted site they stay in the browser).

Where things are: `npm run map` lists every file with what it is for, `npm run map -- storage` the ones about a word, and
`npm run map -- --who runBattle` who uses a function.
`npm run ask -- "does Blizzard seal gear?"` looks a game question up in everything the project knows (`data/`, the docs, comments in the
code) and says how sure each answer is and where it stands.

| Command | What it does |
|---|---|
| `npm run dev` | The app, saving to the project's files |
| `npm test` | All tests |
| `npm run sim -- battle layouts/<build>.yaml --runs 100` | Battles from the command line |
| `npm run build` | The static site, in `dist/` |
| `npm run site` | Builds the static site and serves it at http://127.0.0.1:4173, saving in the browser like the hosted one |

### Publishing

Every push to `main` runs `.github/workflows/deploy.yml`: it runs the tests, builds the site and publishes it on
GitHub Pages (repository **Settings → Pages → Source: GitHub Actions**). A failing test stops the publish.
The tests run in parts on several machines (`.github/workflows/tests.yml`; slow files are listed in `tests/by-length.ts`),
and not at all when exactly the same files already passed when their branch was pushed (`tools/already-tested.ts`).
A change in `rust/` needs its built file committed too: `npm run build:wasm` on Linux or in a cloud session, or take the file
the failed check saved.
So the fastest deploy is a branch that is up to date with `main` and whose Check is green before it's merged.
A first visit starts with an empty account and one example build (`src/ui/starter/example.yaml`).

### Changing what's saved

A saved account or build must **never** become impossible to load in a newer version. If a change alters what
goes into the account or a build file:

1. raise `SAVE_VERSION` in `src/engine/saves/files.ts`,
2. add a migration step from the previous version in `src/engine/saves/migrate.ts` (never edit a released step),
3. add frozen example files of the new version in `tests/fixtures/saves/<version>/` (never edit old ones).

`tests/engine/saves.test.ts` loads every fixture of every version with the current code.
