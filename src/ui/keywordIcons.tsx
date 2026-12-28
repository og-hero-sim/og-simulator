/**
 * Small icons before keywords in effect text (Burn, Poison, HP …), like the game's descriptions (user, 2026-12-12:
 * "use the images here whenever possible"). Pictures: the wiki's Stats and Effects page
 * (https://overgearedhero.fandom.com/wiki/Stats_and_Effects, fetched 2026-12-12, source: wiki, verified: false),
 * saved in data/images/stats/. Only the picture is shown; the text stays as written.
 */
import { Fragment, type ReactNode } from 'react';
import { assetUrl } from './assets';

/** Keyword (whole word, as written in effect text) → icon in data/images/stats/. Longer ones first. */
export const KEYWORD_ICONS: [string, string][] = [
  ['Extra Attack', 'extra_attack'],
  ['Item Haste', 'item_haste'],
  ['Crit Rate', 'crit_rate'],
  ['Invincible', 'invincible'],
  ['Accuracy', 'accuracy'],
  ['Cooldown', 'cooldown'],
  ['Cleanse', 'cleanse'],
  ['Poison', 'poison'],
  ['Freeze', 'freeze'],
  ['Swift', 'haste'],
  ['Focus', 'focus'],
  ['Dodge', 'dodge'],
  ['Regen', 'regen'],
  ['Spike', 'spike'],
  ['Block', 'block'],
  ['Burn', 'burn'],
  ['Stun', 'stun'],
  ['Seal', 'seal'],
  ['Vamp', 'vamp'],
  ['Heal', 'heal'],
  ['ATK', 'atk'],
  ['HP', 'hp'],
];

// "[dot] Weapon": the bag's yellow dot and the word in yellow, like the game ("On ● Item Inflicting Burn"; user,
// 2026-12-13: the same everywhere, always yellow). Group 2 = the word after a dot, group 3 = a keyword.
const RE = new RegExp(`\\[dot\\]\\s*([A-Za-z]+)|\\b(${KEYWORD_ICONS.map(([k]) => k.replace(/ /g, '\\s')).join('|')})\\b`, 'g');

/** Effect text for places that can't show pictures (tooltips): "[dot]" as a dot character. */
export const plainDots = (text: string): string => plainText(text).replace(/\[dot\]\s*/g, '● ');

/** The wiki's _emphasis_ marks taken off: they showed as stray underscores (Discord suggestion, 2026-12-27). */
export const plainText = (text: string): string => text.replace(/(^|[\s(])_(?=\S)/g, '$1').replace(/(\S)_(?=$|[\s.,;:)])/g, '$1');
const ICON = new Map(KEYWORD_ICONS.map(([k, f]) => [k, f]));

/** URL of a Stats and Effects icon by its file name ('' if missing). */
export const statIcon = (name: string): string => assetUrl(`images/stats/${name}.png`);

/** The text with a small icon before each keyword. */
export function IconText({ text: raw }: { text: string }): ReactNode {
  const text = plainText(raw);
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(RE)) {
    if (m[1]) {
      out.push(text.slice(last, m.index));
      out.push(
        <span key={m.index} className="kw-dot-word">
          <span className="kw-dot" aria-label="dot" />
          {m[1]}
        </span>,
      );
      last = m.index! + m[0].length;
      continue;
    }
    const src = statIcon(ICON.get(m[2]!.replace(/\s/g, ' '))!);
    if (!src) continue;
    out.push(text.slice(last, m.index));
    out.push(
      <Fragment key={m.index}>
        <img className="kw-icon" src={src} alt="" aria-hidden="true" />
        {m[2]}
      </Fragment>,
    );
    last = m.index! + m[2]!.length;
  }
  if (!out.length) return text;
  out.push(text.slice(last));
  return <>{out}</>;
}
