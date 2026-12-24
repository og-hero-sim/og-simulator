/**
 * Enemy weapon catalogue (plan v2): for each enemy weapon, damage on its card ÷ the monster's combat power. Learned
 * from every monster whose power the player could see; used to estimate the power of gauntlet monsters 1-3, whose
 * power the game never shows. The 4th monster's real power checks the estimate.
 */
import type { MonsterSubmission } from '../../src/engine/saves/monsterCode';
import { norm } from './build';

export interface WeaponSample {
  name: string;
  damage: number;
  power: number;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** Damage / power per weapon name (normalised), the median of all samples. */
export function ratios(samples: readonly WeaponSample[]): Map<string, { name: string; ratio: number; samples: number }> {
  const by = new Map<string, { name: string; rs: number[] }>();
  for (const s of samples) {
    if (!(s.power > 0) || !(s.damage > 0)) continue;
    const k = norm(s.name);
    const e = by.get(k) ?? { name: s.name, rs: [] };
    e.rs.push(s.damage / s.power);
    by.set(k, e);
  }
  return new Map([...by].map(([k, e]) => [k, { name: e.name, ratio: median(e.rs), samples: e.rs.length }]));
}

/** Weapon samples a finished monster adds (needs its real power). */
export function samplesFrom(m: MonsterSubmission): WeaponSample[] {
  if (!m.combat_power) return [];
  return m.custom_items.filter((c) => (c.damage ?? 0) > 0).map((c) => ({ name: c.name, damage: c.damage!, power: m.combat_power! }));
}

export interface PowerEstimate {
  power: number;
  /** Weapons the estimate came from. */
  from: string[];
}

/** Power from the monster's weapons and the catalogue; null when none of its weapons is known yet. */
export function estimatePower(m: MonsterSubmission, table: ReturnType<typeof ratios>): PowerEstimate | null {
  const guesses: number[] = [];
  const from: string[] = [];
  for (const c of m.custom_items) {
    const r = table.get(norm(c.name));
    if (r && (c.damage ?? 0) > 0) {
      guesses.push(c.damage! / r.ratio);
      from.push(c.name);
    }
  }
  return guesses.length ? { power: median(guesses), from } : null;
}

/** How far an estimate was from the real power (0.1 = 10%). */
export const relativeError = (estimate: number, real: number) => Math.abs(estimate - real) / real;
