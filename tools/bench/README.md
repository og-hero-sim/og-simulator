# Speed benchmark

`npm run bench` times the slow jobs on fixed inputs, so each speed-up step (Web Workers, a smarter optimizer,
tuning, the Rust screenshot reader) can be compared on the same numbers. `--quick` uses tiny counts; name jobs to
run only those (`npm run bench -- battle optimize`); `--json` prints machine-readable results.

## Baseline (2026-12-12, before any speed-up)

Cloud container, 4 cores, Node 22, one thread (nothing runs in parallel yet).

| Job | Total | Per unit |
|---|---|---|
| Monte Carlo, starter build, 1,000 battles | 6.0 s | 6.0 ms per battle |
| Battle with log (Battle page) | | 6-7 ms per battle |
| Build a loadout (once per optimizer candidate) | | 0.1 ms per build |
| Optimizer, 20 seeds × 60 tries × 2 opponents, item changes on (~2,440 battles) | 18.5 s | 7.6 ms per battle |
| Screenshot read, 13 real fixtures (find bags + match items) | 36.7 s | 2.8 s per screenshot |

Where the time goes (CPU profile):

- **Optimizer**: almost all battles. Building loadouts is under 2% of a candidate's time, so fewer battles (smarter
  optimizer) and faster battles (tuning, workers) are what count.
- **Battle**: spread over the tick loop. Garbage collection 10%, event emitting and trace entries about 13%, status
  lookups (`statusPct`, `hasBehaviour`) about 11%.
- **Screenshot read**: 78% in one function, the pixel comparison in `match.ts` (`compare`), plus 7% building
  templates and 7% resampling. That is the part the Rust/WASM reader (with SIMD) targets.

## After the speed-up (2026-12-12)

Same machine, still one thread (`npm run bench`). The optimizer now has a third opponent (a mirror match), so
compare its time per battle.

| Job | Before | After |
|---|---|---|
| Monte Carlo, per battle | 6.0 ms | 3.1 ms |
| Battle with log, per battle | 6-7 ms | 3.9 ms |
| Optimizer, per battle | 7.6 ms | 4.0 ms |
| Screenshot read, per screenshot (3 repeats) | 2.8 s | 2.4 s (about 2.0 s once templates are cached) |

On top of that the page now splits this work over Web Workers (one per core but one): in a real browser on a
4-core machine a 2,000-battle Monte Carlo went from 9.1 s to 3.6 s before the tuning above.

What changed: Web Workers (`src/ui/workers`), the tuned battle loop (log text only when logging, cached listener
lists, statuses by behaviour, no breakdown for runs nobody reads) and cached screenshot templates. Checked with
`npx tsx tools/bench/parity.ts`: 1,800 random-build battles hash the same before and after.

Tried and left out: dropping clearly worse optimizer builds early (only 3-5% fewer battles, since the search keeps
most changes) and a Rust/WebAssembly pixel comparison (identical results but only ~15% faster than TypeScript;
the patch is kept in the project files, `speed-up/rust-screenshot-kernel.patch`).

## Second speed-up (2027-01-01)

CPU time, median of 5 alternating runs of the code before and after, one thread, same results (see below).

| Job | Change |
|---|---|
| Optimizer | -66% (spots that can't fit are ruled out before the bag is built) |
| Arena fights between real builds | -31% |
| Monte Carlo, starter build | -18% |
| Battle with log | -29% |

What's left: reading the game data is about 75% YAML parsing (the `yaml` library), and a screenshot is about 88% the
pixel comparison, in TypeScript and in WebAssembly alike (WebAssembly is about 20% faster).

## Did a change alter a result?

Write the output of both to files before the change, run them again after it and `diff`: every line must be the same.

- `npx tsx tools/bench/parity.ts 40`: random bags against the three bench opponents (seconds).
- `npx tsx tools/bench/parity-wide.ts [part ...]`: everything the engine gives out (about two minutes): arena fights between
  real builds, every item and gear piece in random builds, raids, gauntlets, typed-in monsters, the rule settings the other way
  round, the replay's frames, Monte Carlo totals, the optimizer, puzzles and arena scores, stats, the loaded data, save files,
  build codes and screenshots. After a data change its output is different, of course: compare on the same data.
