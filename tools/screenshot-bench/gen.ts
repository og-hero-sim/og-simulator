// Random builds for the screenshot bench: writes /tmp/bench/builds.json [{code, items:[{item,x,y,rotation}]}]
import { writeFileSync } from 'node:fs';
import { parse } from 'yaml';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { footprintOf, placeFootprint, type Rotation } from '../../src/engine/bag';
import { Rng } from '../../src/engine/rng';
import { writeBuild } from '../../src/engine/saves';
import { encodeBuildCode } from '../../src/engine/saves/buildCode';
import { DATA } from '../../tests/screenshot-helpers';

const data = loadGameDataFromDir(DATA).data;
const N = Number(process.argv[2] ?? 20);
const seed = Number(process.argv[3] ?? 1);
const rng = new Rng(seed);
const pool = [...data.items.values()].filter((d) => d.image && footprintOf(d) && !['pet_spawn', 'skin_spawn'].includes((d as any).kind) && !(d as any).temporary);
const gearPool = [...data.gear.values()].filter((d) => d.image && footprintOf(d));
const out = [];
for (let n = 0; n < N; n++) {
  const occ = new Set<string>();
  const placements: { item: string; x: number; y: number; rotation: Rotation }[] = [];
  const gear = { weapon: null as any, shield: null as any, rings: [] as any[], gloves: [] as any[] };
  const want = 6 + rng.int(14);
  for (let tries = 0; tries < 400 && placements.length < want; tries++) {
    const useGear = rng.chance(20);
    const d = useGear ? gearPool[rng.int(gearPool.length)]! : pool[rng.int(pool.length)]!;
    if (useGear) {
      const g = d as any;
      if (g.slot === 'weapon' && gear.weapon) continue;
      if (g.slot === 'shield' && gear.shield) continue;
      if (g.slot === 'ring' && gear.rings.length >= 2) continue;
      if (g.slot === 'glove' && gear.gloves.length >= 2) continue;
    }
    const rotation = ([0, 90, 180, 270] as Rotation[])[rng.int(4)]!;
    const x = rng.int(8), y = rng.int(6);
    const cells = placeFootprint(footprintOf(d)!, { x, y, rotation }).cells;
    if (cells.some((c) => c.x < 0 || c.y < 0 || c.x >= 8 || c.y >= 6 || occ.has(`${c.x},${c.y}`))) continue;
    // Normalised origin: placeFootprint uses x,y as the origin of the oriented shape.
    cells.forEach((c) => occ.add(`${c.x},${c.y}`));
    placements.push({ item: d.id, x, y, rotation });
    if (useGear) {
      const g = d as any;
      const ref = { id: d.id, rarity: ['common', 'rare', 'epic', 'legendary'][rng.int(4)], tier: 0, level: 1 };
      if (g.slot === 'weapon') gear.weapon = ref;
      else if (g.slot === 'shield') gear.shield = ref;
      else if (g.slot === 'ring') gear.rings.push(ref);
      else gear.gloves.push(ref);
    }
  }
  const layout: any = { placements, setup: { gear } };
  const file = parse(writeBuild(layout));
  const code = encodeBuildCode(file, { build: true, gear: true, pets: false, skins: false, battle: false });
  out.push({ code, items: placements });
}
writeFileSync('/tmp/bench/builds.json', JSON.stringify(out));
console.log(out.length, 'builds; items', out.map((o) => o.items.length).join(','));
