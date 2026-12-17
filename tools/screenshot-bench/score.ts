// Reads every bench screenshot and scores it against the build: per item exact (id+cells), id-only, missed, junk.
import { readFileSync, readdirSync } from 'node:fs';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { footprintOf, placeFootprint } from '../../src/engine/bag';
import { catalogFrom, findBags, recognizeItems } from '../../src/engine/screenshot';
import { DATA, readPng, spriteLoader } from '../../tests/screenshot-helpers';

const data = loadGameDataFromDir(DATA).data;
const catalog = catalogFrom([...data.items.values(), ...data.gear.values()], spriteLoader());
const builds = JSON.parse(readFileSync('/tmp/bench/builds.json', 'utf8'));
const dir = process.argv[2] ?? '/tmp/bench/shots';
const suffix = process.argv[3] ?? '-full.png';
const verbose = process.argv.includes('-v');
const cellsKey = (id: string, x: number, y: number, r: any) => {
  const d = data.items.get(id) ?? data.gear.get(id)!;
  return placeFootprint(footprintOf(d)!, { x, y, rotation: r }).cells.map((c) => `${c.x},${c.y}`).sort().join(' ');
};
let tot = 0, exact = 0, idOnly = 0, junk = 0, gridFail = 0;
const confusions = new Map<string, number>();
const [shard, shards] = (process.env.SHARD ?? '0/1').split('/').map(Number);
for (const f of readdirSync(dir).filter((f) => f.endsWith(suffix)).sort((a, b) => parseInt(a) - parseInt(b)).filter((f) => parseInt(f) % shards! === shard)) {
  const i = parseInt(f);
  const want = builds[i].items as { item: string; x: number; y: number; rotation: number }[];
  tot += want.length;
  const img = readPng(`${dir}/${f}`);
  const bags = findBags(img);
  const g = bags.find((b) => b.cols === 8 && b.rows === 6);
  if (!g) { gridFail++; console.log(f, 'NO GRID', bags.map((b) => `${b.cols}x${b.rows}`)); continue; }
  // Bag width in screenshot may be narrower (empty columns); offset by g's column origin is not known → assume full 8x6.
  const got = recognizeItems(img, g, catalog, { spriteScale: g.spriteScale });
  const wantBy = new Map(want.map((w) => [cellsKey(w.item, w.x, w.y, w.rotation), w]));
  const used = new Set<string>();
  let e = 0, io = 0, j = 0;
  for (const r of got) {
    const k = r.cells.map((c) => `${c.x},${c.y}`).sort().join(' ');
    const w = wantBy.get(k);
    if (w && w.item === r.itemId) { e++; used.add(k); }
    else {
      // any wanted item overlapping
      const ov = want.find((w) => cellsKey(w.item, w.x, w.y, w.rotation).split(' ').some((c) => k.split(' ').includes(c)));
      if (ov && ov.item === r.itemId) { io++; used.add(cellsKey(ov.item, ov.x, ov.y, ov.rotation)); }
      else { j++; if (verbose) console.log("  junk", r.itemId, r.x, r.y, r.rotation, r.score.toFixed(2)); if (ov) confusions.set(`${ov.item} -> ${r.itemId}`, (confusions.get(`${ov.item} -> ${r.itemId}`) ?? 0) + 1); else confusions.set(`(empty) -> ${r.itemId}`, (confusions.get(`(empty) -> ${r.itemId}`) ?? 0) + 1); }
    }
  }
  const missed = want.filter((w) => !used.has(cellsKey(w.item, w.x, w.y, w.rotation)));
  for (const m of missed) if (!got.some((r) => r.cells.some((c) => cellsKey(m.item, m.x, m.y, m.rotation).split(' ').includes(`${c.x},${c.y}`)))) confusions.set(`${m.item} -> (nothing)`, (confusions.get(`${m.item} -> (nothing)`) ?? 0) + 1);
  exact += e; idOnly += io; junk += j;
  if (verbose) console.log(f, `${g.spriteScale} conf ${g.confidence.toFixed(2)} pitch ${g.pitch.toFixed(1)}: ${e}/${want.length} exact, ${io} id-only, ${j} junk; missed ${missed.map((m) => m.item).join(', ')}`);
}
if (process.env.SHARD) { console.log('JSON' + JSON.stringify({ tot, exact, idOnly, junk, gridFail, conf: [...confusions] })); process.exit(0); }
console.log(`TOTAL ${tot} items: exact ${exact} (${((100 * exact) / tot).toFixed(1)}%), id-only ${idOnly}, junk ${junk}, grid fails ${gridFail}`);
const top = [...confusions].sort((a, b) => b[1] - a[1]).slice(0, 25);
console.log(top.map(([k, v]) => `${v}× ${k}`).join('\n'));
