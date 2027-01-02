/**
 * Optimize without the site: improves a player's build code the way the Optimize page does, for answers in the ask-claude channel.
 *
 *   npm run optimize-code -- <file with the code> <arena | raid | testing | chapter> [--enemy <id>] [--top 8] [--items] [--budget <coins>]
 *                            [--tries 60] [--fights 20] [--out <file for the new code>]
 *
 * Arena fights the best builds of the build ladder (--top), with the player's own HP, ATK and Block on both sides. Raid and testing
 * (target dummy) go for damage. Chapter needs --enemy. --items lets it change shop items too, within --budget or what the bag costs now.
 * The numbers it prints come from new fights the search never saw, so a lucky search doesn't look like a better build.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parse, stringify } from 'yaml';
import { ladderBuilds, readLadder } from '../../src/engine/arena/ladder';
import { sideOf } from '../../src/engine/arena/league';
import { applySetup } from '../../src/engine/layoutSetup';
import type { GameData } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout, buildValue } from '../../src/engine/loadout';
import type { LayoutData, Profile } from '../../src/engine/model';
import { type Candidate, type OptimizeOptions, type Opponent, optimize, withMyBaseStats } from '../../src/engine/optimize';
import { opponentOf } from '../../src/engine/placement/score';
import { readAccount, readBuild, writeBuild } from '../../src/engine/saves';
import { DEFAULT_PARTS, decodeBuildCode, encodeBuildCode } from '../../src/engine/saves/buildCode';
import { validateLoadout } from '../../src/engine/validate';
import type { Battle, Section } from '../../src/ui/state/battleKinds';
import { LADDER_URL } from '../../src/ui/state/ladder';
import { bagForMode, optimizeSetup } from '../../src/ui/state/optimizeSetup';

/** A code as a build and its profile. `bare`: no profile in it, so stars, skill links, blessings, HP and ATK are only the simulator's starting values. */
export function openCode(data: GameData, code: string): { layout: LayoutData; profile: Profile; bare: boolean; notes: string[] } {
  const d = decodeBuildCode(code);
  const { layout, notes } = readBuild(stringify(d.build), { data }, 'The build code');
  const account = readAccount(d.account ? stringify(d.account) : null);
  return { layout, profile: applySetup(account.profile, layout.setup), bare: !d.account, notes: [...notes, ...account.notes].map((n) => n.message) };
}

interface Ask {
  section: Section;
  enemy?: string;
  /** Arena: who to beat. */
  rivals?: { name: string; profile: Profile; layout: LayoutData }[];
  items?: boolean;
  budget?: number;
  tries: number;
  fights: number;
}
interface Improved {
  before: Candidate;
  after: Candidate;
  /** What was changed, in order. */
  changes: string[];
  layout: LayoutData;
  warnings: string[];
  goal: 'win' | 'damage';
}

const finish = <T, R>(gen: Generator<T, R, undefined>): R => {
  let r = gen.next();
  while (!r.done) r = gen.next();
  return r.value;
};

export function improve(data: GameData, mine: { layout: LayoutData; profile: Profile }, ask: Ask): Improved {
  const mode = ask.section === 'chapter' ? 'stage' : ask.section === 'testing' ? 'target_dummy' : ask.section;
  const setup = optimizeSetup(data, ask.section, { mode, enemy: ask.enemy, seed: 1, runs: 1 } as Battle);
  if (setup.problem) throw new Error(setup.problem);
  const opponents: Opponent[] =
    setup.against === 'enemy'
      ? [{ name: setup.enemy!.name, enemy: setup.enemy!.fights }]
      : (ask.rivals ?? []).map((r) => ({ name: r.name, enemy: [opponentOf(withMyBaseStats({ profile: r.profile }, mine.profile).profile, r.layout, r.name)] }));
  const bag = bagForMode(data, setup, mine.layout.placements);
  const base = { ...mine.layout, placements: bag.placements };
  const arena = setup.against === 'builds';
  const opts: OptimizeOptions = {
    seeds: ask.fights, iterations: ask.tries, temperature: 5, seedBase: 1, searchSeed: 1, keepSkinQuests: true,
    shieldWeight: arena ? 50 : 0, balance: arena, allowItemChanges: !!ask.items,
    ...(ask.items && setup.shopItems ? { valueBudget: ask.budget ?? buildValue(buildLoadout(data, mine.profile, base)).total } : {}),
    mode: setup.mode, goal: setup.goal, shopItems: setup.shopItems, durationS: setup.durationS,
  };
  const found = finish(optimize(data, mine.profile, base, opponents, opts));
  const again = (placements: LayoutData['placements'], damageRef?: number) =>
    finish(optimize(data, mine.profile, { ...base, placements }, opponents, { ...opts, iterations: 0, cleanup: false, seeds: Math.max(100, ask.fights), seedBase: 500_000, damageRef })).best;
  const before = again(base.placements);
  const after = again(found.best.placements, setup.goal === 'damage' ? before.opponents[0]!.dealt : undefined);
  const changes: string[] = [];
  for (let c: Candidate | undefined = found.best; c && c.parent !== null; c = found.candidates.find((x) => x.id === c!.parent)) changes.unshift(c.change);
  const layout = { ...base, placements: found.best.placements };
  return { before, after, changes, layout, goal: setup.goal, warnings: [...found.warnings, ...(bag.left.length ? [`${bag.left.length} shop items left out: none are allowed in this mode.`] : []), ...validateLoadout(buildLoadout(data, mine.profile, layout)).map((i) => `${i.level}: ${i.message}`)] };
}

/** The build as a code to paste: the player's own profile stays as it is. */
export const codeOf = (layout: LayoutData): string => encodeBuildCode(parse(writeBuild(layout)) as Record<string, unknown>, DEFAULT_PARTS, null);

async function main(): Promise<void> {
  const { values: v, positionals: [file, section] } = parseArgs({ allowPositionals: true, options: { enemy: { type: 'string' }, top: { type: 'string', default: '8' }, items: { type: 'boolean' }, budget: { type: 'string' }, tries: { type: 'string', default: '60' }, fights: { type: 'string', default: '20' }, out: { type: 'string' } } });
  if (!file || !section) throw new Error('npm run optimize-code -- <file with the code> <arena | raid | testing | chapter> [options]');
  const loaded = loadGameDataFromDir(join(import.meta.dirname, '../../data'));
  if (!loaded.ok) throw new Error('The game data has errors (npm run check-data).');
  const { data } = loaded;
  const mine = openCode(data, readFileSync(file, 'utf8').trim());
  for (const n of mine.notes) console.log(`NOTE: ${n}`);
  if (mine.bare) console.log('NOTE: the code has no profile. Stars, skill links, blessings, HP and ATK are the starting values: ask for a code with the profile, or say so in the answer.');
  let rivals: Ask['rivals'];
  if (section === 'arena') {
    const ladder = readLadder(await (await fetch(LADDER_URL)).json());
    if (!ladder) throw new Error("The build ladder can't be read.");
    rivals = ladderBuilds(data, ladder).slice(0, Number(v.top)).map((b) => ({ name: b.name, ...sideOf(data, b.limits, b.entry) }));
  }
  const r = improve(data, mine, { section: section as Section, enemy: v.enemy, rivals, items: v.items, budget: v.budget ? Number(v.budget) : undefined, tries: Number(v.tries), fights: Number(v.fights) });
  for (const w of r.warnings) console.log(`NOTE: ${w}`);
  for (const [i, o] of r.before.opponents.entries()) {
    const n = r.after.opponents[i]!;
    console.log(`${o.name}: won ${Math.round(100 * o.winRate)}% -> ${Math.round(100 * n.winRate)}%, damage ${Math.round(o.dealt)} -> ${Math.round(n.dealt)}`);
  }
  console.log(`All: won ${Math.round(100 * r.before.winRate)}% -> ${Math.round(100 * r.after.winRate)}%, score ${r.before.meanScore.toFixed(1)} -> ${r.after.meanScore.toFixed(1)}`);
  console.log(r.changes.length ? `Changes:\n${r.changes.map((c) => `- ${c}`).join('\n')}` : 'No change did better.');
  const name = (id: string) => data.items.get(id)?.name ?? data.gear.get(id)?.name ?? id;
  console.log(`Bag:\n${r.layout.placements.map((p) => `- ${name(p.item)}: column ${p.x + 1}, row ${p.y + 1}, turned ${p.rotation}`).join('\n')}`);
  if (v.out) writeFileSync(v.out, codeOf(r.layout));
  else console.log(codeOf(r.layout));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
