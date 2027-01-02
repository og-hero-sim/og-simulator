/**
 * What kind of build it is (the owner, 2027-01-02: "Add the tags too", after a player's idea: Burn, Spike, Stall and so on). Nobody types
 * them in: they come out of real fights, against the league's builds and against a copy of itself, so they stay right when a build or
 * the simulator changes. The numbers are [UNVERIFIED]: picked so that the 45 builds of 2027-01-02 get what their makers called them.
 */
import { runBattle } from '../combat/battle';
import type { BattleResult } from '../combat/types';
import type { GameData } from '../loader';
import { opponentOf } from '../placement/score';
import { type ArenaEntry, type Limits, loadoutOf, sideOf } from './league';

/** A status, or a tag of items, that deals at least this share of its damage. */
const DAMAGE_SHARE = 0.25;
/** The items whose own damage counts together, by their tag; an item with two of them counts for the first. */
const ITEM_TAGS = ['spell', 'creature', 'weapon'] as const;
/** Statuses that hold the enemy back, by what they do: at least this many stacks in a fight. */
const HOLDS: Readonly<Record<string, number>> = { stun: 5, slow: 200 };
/** Ends at least this share of the fights it wins with an Execute. */
const EXECUTE_SHARE = 1 / 3;
/** Against a copy of itself a fight lasts this long, and it gains this many times its HP in Block and healing. */
const STALL = { seconds: 25, hp: 3 };
/** Fights against each of the others, and against itself. */
const FIGHTS = 4;

/** The tags that aren't a status (data/statuses.yaml has those). */
export const OTHER_KINDS = [...ITEM_TAGS, 'execute', 'stall'] as const;

/** Its kinds, what deals the most damage first: ids of statuses and of OTHER_KINDS. */
export function kindsOf(data: GameData, limits: Limits, e: ArenaEntry, foes: readonly ArenaEntry[]): string[] {
  const me = sideOf(data, limits, e);
  const lo = loadoutOf(data, me);
  const tags = new Map([...data.items.values(), ...data.gear.values()].map((i) => [i.name, ITEM_TAGS.find((t) => (i.tags as readonly string[]).includes(t))]));
  const fight = (foe: typeof me, seed: number) => runBattle(lo, [opponentOf(foe.profile, foe.layout)], { mode: 'arena', seed, trace: false, log: true });

  const damage: Record<string, number> = {};
  const stacks: Record<string, number> = {};
  let won = 0;
  let executed = 0;
  const fights = foes.flatMap((f, i) => {
    const side = sideOf(data, limits, f);
    return Array.from({ length: FIGHTS }, (_, k) => fight(side, 700 + FIGHTS * i + k));
  });
  for (const r of fights) {
    for (const it of mine(r)) {
      const tag = tags.get(it.name.replace(/ #\d+$/, ''));
      if (tag) damage[tag] = (damage[tag] ?? 0) + it.damage;
      for (const [s, n] of Object.entries(it.statuses)) stacks[s] = (stacks[s] ?? 0) + n / fights.length;
    }
    for (const [s, d] of Object.entries(r.statusDamage)) {
      // Damage the enemy only takes later (Bleed) isn't something this build does.
      if (data.statuses.get(s)?.behaviour !== 'delayed_hp_loss') damage[s] = (damage[s] ?? 0) + d;
    }
    if (r.winner === 'player') {
      won++;
      if (r.log.some((x) => x.side === 'player' && x.type === 'effect' && x.detail?.includes(': executes '))) executed++;
    }
  }
  const all = Object.values(damage).reduce((a, b) => a + b, 0);
  const copies = Array.from({ length: FIGHTS }, (_, k) => fight(me, 900 + k));
  const average = (of: (r: BattleResult) => number) => copies.reduce((a, r) => a + of(r), 0) / copies.length;
  const lasts = average((r) => r.duration);
  const gains = average((r) => mine(r).reduce((a, it) => a + it.block + it.healing, 0) / r.player.maxHp);
  return [
    ...Object.entries(damage).filter(([, d]) => all > 0 && d / all >= DAMAGE_SHARE).sort((x, y) => y[1] - x[1]).map(([k]) => k),
    ...Object.entries(stacks).filter(([s, n]) => n >= (HOLDS[data.statuses.get(s)?.behaviour ?? ''] ?? Infinity)).map(([s]) => s),
    ...(executed && executed / won >= EXECUTE_SHARE ? ['execute'] : []),
    ...(lasts >= STALL.seconds && gains >= STALL.hp ? ['stall'] : []),
  ];
}

const mine = (r: BattleResult) => Object.values(r.items).filter((it) => it.side === 'player');
