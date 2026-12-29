/** A skin's skill text with the numbers it has at a star level (the entry's `at_stars`); as written when it has none. */
import type { Skin } from '../../engine/loader';

export function skinSkillText(skin: Skin, stars: number): string {
  const s = skin.skill;
  if (!s) return '';
  const at = s.at_stars;
  if (!at) return s.reward;
  const n = Math.max(0, Math.min(5, stars));
  const fill = (t: string) => t.replace(/\{(\d+)\}/g, (_, k: string) => String(at.values[Number(k) - 1]?.[n] ?? '?'));
  const text = fill(at.text ?? s.reward);
  return n > 0 && at.more ? `${text} ${fill(at.more)}` : text;
}
