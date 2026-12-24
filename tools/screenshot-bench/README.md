# Screenshot import bench

Random builds rendered in this simulator, screenshotted and read back by the screenshot import, to measure and
improve it (user, 2026-12-12). Not part of the test run; the fixtures it found problems with are in
`tests/fixtures/screenshots/sim-*`.

1. `npx tsx tools/screenshot-bench/gen.ts 40 7` writes 40 random builds (seed 7) to `/tmp/bench/builds.json`.
2. Start the dev server on port 5179 (`npx vite --port 5179`), then `node tools/screenshot-bench/shoot.cjs 1400 900 1`
   (viewport width, height, zoom; `OUT=/tmp/bench/other` for another folder).
3. Optional: `npx tsx tools/screenshot-bench/variants.ts` makes JPEG, scaled-down and cropped copies.
4. `tools/screenshot-bench/pscore.sh /tmp/bench/shots` scores a folder (4 processes; `-v` per shot).
