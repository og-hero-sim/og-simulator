/** The kinds of builds on the ladder with their names and the game's icons: Burn, Spike, Stall and so on (worked out on the server: src/engine/arena/kinds.ts). */
import type { OTHER_KINDS } from '../../engine/arena/kinds';
import type { ShownBuild } from '../../engine/arena/ladder';
import type { GameData } from '../../engine/loader';
import { assetUrl, itemTagIcon, statusIcon } from '../assets';

interface Kind {
  name: string;
  icon: string;
  title: string;
}

const OTHER: Record<(typeof OTHER_KINDS)[number], () => Kind> = {
  weapon: () => ({ name: 'Weapon', icon: statusIcon('Attack'), title: "Its weapons' own hits do much of the damage" }),
  spell: () => ({ name: 'Spell', icon: itemTagIcon('Magic'), title: "Its Spells' own hits do much of the damage" }),
  creature: () => ({ name: 'Creature', icon: itemTagIcon('Pet'), title: "Its Creatures' own hits do much of the damage" }),
  execute: () => ({ name: 'Execute', icon: statusIcon('Fatigue'), title: 'Often wins by executing its opponent' }),
  stall: () => ({ name: 'Stall', icon: statusIcon('Block'), title: 'Outlasts its opponent with Block and healing' }),
};

/** Null: a kind this version of the site doesn't know. */
export function kindOf(data: GameData, id: string): Kind | null {
  const status = data.statuses.get(id);
  if (!status) return id in OTHER ? OTHER[id as keyof typeof OTHER]() : null;
  const deals = status.behaviour === 'slow' || status.behaviour === 'stun' ? `Puts a lot of ${status.name} on its opponent` : `${status.name} does much of its damage`;
  return { name: status.name, icon: assetUrl(status.icon), title: deals };
}

export const kindNames = (data: GameData, b: Pick<ShownBuild, 'kinds'>): string[] => (b.kinds ?? []).flatMap((id) => kindOf(data, id)?.name ?? []);

/** Every kind these builds have, the most common first. */
export function kindsIn(data: GameData, builds: readonly ShownBuild[]): { id: string; kind: Kind; count: number }[] {
  const counts = new Map<string, number>();
  for (const id of builds.flatMap((b) => b.kinds ?? [])) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts].flatMap(([id, count]) => { const kind = kindOf(data, id); return kind ? [{ id, kind, count }] : []; }).sort((a, b) => b.count - a.count || (a.id < b.id ? -1 : 1));
}
