/**
 * Adds builds people really play to data/real_builds.yaml, the ones the puzzles deal: `npm run real-builds`. They come from
 * - the build ladder's own list (bot/ladder-builds.yaml: players' builds and counters),
 * - the arena builds (data/arena_builds.yaml): every one a player made, and the simulator's best for each hero if it's a good one.
 * Builds already in the file stay as they are, and one that's nearly the same as one of them is left out. New ones count from
 * tomorrow (or the day given), so today's puzzle stays the same for everyone.
 *
 *   npm run real-builds -- [2027-01-01]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { accountIn, decodeOwnBuild } from '../../src/engine/arena/account';
import { encodeLeagueBuild } from '../../src/engine/arena/code';
import { type ArenaEntry, limitsOf } from '../../src/engine/arena/league';
import { isSpawnItem } from '../../src/engine/combat/spawns';
import { loadGameDataFromDir } from '../../src/engine/loader-node';

/** This much of two bags the same = the same build. */
const SAME = 0.7;
/** The simulator's builds win at least this much of their fights (%) in their league. */
const GOOD = 50;

const root = join(import.meta.dirname, '..', '..');
const file = join(root, 'data', 'real_builds.yaml');
const { data } = loadGameDataFromDir(join(root, 'data'));
const since = process.argv.slice(2).find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) ?? new Date(Date.now() + 864e5).toISOString().slice(0, 10);

interface Found {
  name: string;
  code: string;
  entry: Pick<ArenaEntry, 'hero' | 'gear' | 'mythic' | 'pets' | 'placements'>;
  pets: Record<string, number>;
  artifact: number | null;
}
const found: Found[] = [];
for (const b of parse(readFileSync(join(root, 'bot', 'ladder-builds.yaml'), 'utf8')) as { name: string; code: string }[]) {
  const own = decodeOwnBuild(data, b.code);
  if (own) found.push({ name: b.name, code: b.code, entry: own.entry, pets: own.account.pets, artifact: own.account.artifact });
  else console.log(`Can't read ${b.name}.`);
}
const mean = (xs: number[] = []) => xs.reduce((a, x) => a + x, 0) / Math.max(1, xs.length);
const perHero = new Set<string>();
const arena = data.arena_builds.filter((b) => !b.gone);
for (const b of [...arena.filter((x) => x.by), ...arena.filter((x) => !x.by).sort((x, y) => mean(y.wins) - mean(x.wins))]) {
  if (!b.by && (perHero.has(b.hero) || mean(b.wins) < GOOD)) continue;
  if (!b.by) perHero.add(b.hero);
  const placements = b.bag.map((line, i) => {
    const [item, x, y, rotation] = line.split(' ') as [string, string, string, string];
    return { id: `p${i + 1}`, item, x: Number(x), y: Number(y), rotation: Number(rotation) as 0, supply: false };
  });
  const entry: ArenaEntry = { hero: b.hero, gear: b.gear, mythic: b.mythic, pets: b.pets, links: b.links, blessings: b.blessings, skins: b.skins, placements };
  const account = accountIn(data, limitsOf(data, b.league)!, entry);
  found.push({ name: b.name, code: encodeLeagueBuild(b.league, entry), entry, pets: account.pets, artifact: account.artifact });
}

/** The items, without what the pets bring by themselves. */
const own = (f: Found) => f.entry.placements.filter((p) => !isSpawnItem(data, p.item));
const known = data.real_builds.map((b) => ({ hero: b.hero, name: b.name, items: b.bag.map((l) => l.split(' ')[0]!) }));
const alike = (a: string[], b: string[]) => {
  const left = [...b];
  const both = a.filter((x) => left.includes(x) && left.splice(left.indexOf(x), 1)).length;
  return (2 * both) / (a.length + b.length);
};
const lines: string[] = [];
for (const f of found) {
  const { hero, gear, mythic, pets } = f.entry;
  const items = own(f).map((p) => p.item);
  if (!gear.weapon || !gear.shield || known.some((k) => k.hero === hero && alike(k.items, items) >= SAME)) continue;
  const plain = f.name.replace(`${data.heroes.get(hero)!.name}: `, '');
  const taken = (n: string) => known.some((k) => k.hero === hero && k.name === n);
  const name = Array.from({ length: 99 }, (_, i) => (i ? `${plain} ${i + 1}` : plain)).find((n) => !taken(n))!;
  known.push({ hero, name, items });
  lines.push(
    `  - name: ${JSON.stringify(name)}`,
    `    since: '${since}'`,
    `    hero: ${hero}`,
    `    gear: { weapon: ${gear.weapon}, shield: ${gear.shield}, rings: [${gear.rings.join(', ')}], gloves: [${gear.gloves.join(', ')}] }`,
    ...(mythic.length ? [`    mythic: [${[...new Set(mythic)].join(', ')}]`] : []),
    ...(f.artifact === null ? [] : [`    artifact: ${f.artifact}`]),
    ...(pets.length ? [`    pets: [${pets.map((id) => `{ id: ${id}, stars: ${f.pets[id] ?? 0} }`).join(', ')}]`] : []),
    `    bag: [${own(f).map((p) => `${p.item} ${p.x} ${p.y} ${p.rotation}`).join(', ')}]`,
    `    code: ${f.code}`,
  );
}
if (lines.length) writeFileSync(file, `${readFileSync(file, 'utf8').trimEnd()}\n${lines.join('\n')}\n`);
console.log(`Added ${lines.filter((l) => l.startsWith('  - name')).length} builds from ${since} on.`);
