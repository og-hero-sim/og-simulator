/** A small pixel-art picture beside a name (heroes, pets, skins, auras). Nothing when there's no picture. */
import { assetUrl } from '../assets';

export function Pic({ icon, src, size = 22, alt = '' }: { icon?: string; src?: string; size?: number; alt?: string }) {
  const url = src ?? assetUrl(icon);
  if (!url) return null;
  return <img className="pic" src={url} alt={alt} width={size} height={size} draggable={false} />;
}

/** The faded lock over what isn't owned or open yet. */
export const Lock = ({ className }: { className: string }) => (
  <svg className={className} viewBox="0 0 16 16" aria-hidden="true">
    <rect x="3" y="7" width="10" height="7.5" rx="1.5" fill="currentColor" />
    <path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" fill="none" stroke="currentColor" strokeWidth="1.8" />
  </svg>
);

/** The pin that keeps an item's details open, in the colour of the text (Discord suggestion, 2027-01-02: the red one looked out of place). */
export const PinIcon = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d="M5 1.5h6v1.6l-1 .8v3.2l2.2 2.1v1.5H8.7V14L8 15l-.7-1v-3.3H3.8V9.2L6 7.1V3.9l-1-.8z" fill="currentColor" />
  </svg>
);

/** A picture greyed with a faded lock when `locked` (not owned; the same look as locked choices in the pickers). */
export function LockPic({ locked, ...p }: { locked: boolean; icon?: string; src?: string; size?: number; alt?: string }) {
  if (!locked) return <Pic {...p} />;
  return (
    <span className="lock-pic" title={p.alt ? `${p.alt}: not owned` : 'Not owned'}>
      <Pic {...p} />
      <Lock className="pic-lock" />
    </span>
  );
}
