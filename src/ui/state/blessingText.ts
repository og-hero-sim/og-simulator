/** A blessing's value with its own unit: most are %, but some are seconds (Outlaw Tactics) or a plain number (Parting Rose). */
import type { GameData } from '../../engine/loader';

export function blessingValue(data: Pick<GameData, 'blessings'>, b: { id: string; value: number }): string {
  const unit = data.blessings.get(b.id)?.unit;
  return `${Number(b.value.toFixed(2))}${unit === 'pct' ? '%' : unit === 'seconds' ? 's' : ''}`;
}

/** What a blessing does, in its own words with its value filled in: "Debuff Reflection +20%". */
export function blessingText(def: { effect_text: string; unit?: string | null }, value: number): string {
  if (!def.effect_text.includes('…')) return def.effect_text;
  const by = /\bby\s*…/.test(def.effect_text);
  const n = Number((by ? Math.abs(value) : value).toFixed(2));
  const shown = `${n > 0 && !by ? '+' : ''}${n}${def.unit === 'pct' ? '%' : def.unit === 'seconds' ? 's' : ''}`;
  return def.effect_text.replace('…', ` ${shown} `).replace(/\s+/g, ' ').trim();
}
