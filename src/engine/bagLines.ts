/** A bag as the lines of the builds' data files (strong_builds, arena_builds …): "item x y rotation" each. */
import type { LayoutData } from './model';

type Placement = LayoutData['placements'][number];

export const bagLines = (ps: readonly Placement[]): string[] => ps.map((p) => `${p.item} ${p.x} ${p.y} ${p.rotation}`);

export const placementsOf = (bag: readonly string[]): (Placement & { id: string })[] =>
  bag.map((line, i) => {
    const [item, x, y, rotation] = line.split(' ') as [string, string, string, string];
    return { id: `p${i + 1}`, item, x: Number(x), y: Number(y), rotation: Number(rotation) as Placement['rotation'], supply: false };
  });
