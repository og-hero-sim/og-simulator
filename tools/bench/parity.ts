/**
 * Battle parity check for engine tuning: fights random builds (fixed seed) against the bench opponents, with and
 * without the log, and prints one hash per battle. Run before and after a change: any difference = the change
 * altered a result.
 *
 *   npx tsx tools/bench/parity.ts [builds] > before.txt
 */
import { createHash } from 'node:crypto';
import { footprintOf, placeFootprint, type Rotation } from '../../src/engine/bag';
import { runBattle } from '../../src/engine/combat/battle';
import { buildLoadout } from '../../src/engine/loadout';
import { Rng } from '../../src/engine/rng';
import { loadInputs } from './bench';

const N = Number(process.argv[2] ?? 40);
const { data, profile, layout, opponents } = loadInputs();
const rng = new Rng('parity');
const pool = [...data.items.values()].filter((d) => footprintOf(d) && !['pet_spawn', 'skin_spawn'].includes((d as { kind?: string }).kind ?? '') && !(d as { temporary?: boolean }).temporary);
const hash = (x: unknown) => createHash('sha1').update(JSON.stringify(x)).digest('hex').slice(0, 12);

for (let n = 0; n < N; n++) {
  const occ = new Set<string>();
  const placements: { id: string; item: string; x: number; y: number; rotation: Rotation; supply: boolean }[] = n === 0 ? [...layout.placements] as never : [];
  const want = 6 + rng.int(14);
  for (let tries = 0; n > 0 && tries < 400 && placements.length < want; tries++) {
    const d = pool[rng.int(pool.length)]!;
    const rotation = ([0, 90, 180, 270] as Rotation[])[rng.int(4)]!;
    const x = rng.int(8);
    const y = rng.int(6);
    const cells = placeFootprint(footprintOf(d)!, { x, y, rotation }).cells;
    if (cells.some((c) => c.x < 0 || c.y < 0 || c.x >= 8 || c.y >= 6 || occ.has(`${c.x},${c.y}`))) continue;
    cells.forEach((c) => occ.add(`${c.x},${c.y}`));
    placements.push({ id: `${d.id}#${placements.length}`, item: d.id, x, y, rotation, supply: false });
  }
  const lo = buildLoadout(data, profile, { ...layout, placements });
  for (const [oi, o] of opponents.entries()) {
    for (const seed of [1, 2, 3]) {
      try {
        const a = runBattle(lo, o.enemy, { seed, log: true });
        const b = runBattle(lo, o.enemy, { seed });
        const c = runBattle(lo, o.enemy, { seed, trace: false });
        const traceOk = hash({ ...b, log: [], trace: [] }) === hash({ ...c, log: [] });
        console.log(`${n} ${oi} ${seed} ${hash(a)} ${hash({ ...b, log: [] })}${traceOk ? '' : ' TRACE-OFF DIFFERS'}`);
      } catch (e) {
        console.log(`${n} ${oi} ${seed} error ${(e as Error).message.slice(0, 60)}`);
      }
    }
  }
}
