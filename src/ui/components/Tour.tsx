/**
 * A guided tour: dims the page, highlights one area at a time ([data-tour="…"]), says what it's for, and
 * switches tabs as it goes. Next / Back / Skip tour; arrow keys move, Escape skips. On "try it" steps the
 * highlighted area can be used (filling in the profile during the tour, user 2026-12-12): clicks pass through to
 * it, popups it opens (a hero's popup, a picker's list) work, and everything else stays blocked.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

interface TourStep {
  /** The tab to show for this step. */
  tab?: string;
  /** [data-tour] of the area to highlight; none = a card in the middle. */
  target?: string;
  title: string;
  text: string;
  /** The highlighted area can be clicked and typed in during this step. */
  interactive?: boolean;
}

interface Props {
  steps: TourStep[];
  onTab: (tab: string) => void;
  /** Each step as it opens (phones open the menu for the sidebar's steps). */
  onStep?: (step: TourStep) => void;
  onClose: () => void;
}

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const PAD = 6;
const CARD_W = 340;

function placeCard(box: Box | null, cardH: number): { top: number; left: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const clampLeft = (x: number) => Math.max(12, Math.min(vw - CARD_W - 12, x));
  if (!box) return { top: Math.max(12, vh / 2 - cardH / 2), left: clampLeft(vw / 2 - CARD_W / 2) };
  const below = box.top + box.height + PAD + 10;
  if (below + cardH < vh - 12) return { top: below, left: clampLeft(box.left) };
  const above = box.top - PAD - 10 - cardH;
  if (above > 12) return { top: above, left: clampLeft(box.left) };
  // Tall area: beside it if there's room, else over its bottom corner.
  const right = box.left + box.width + PAD + 10;
  if (right + CARD_W < vw - 12) return { top: Math.max(12, Math.min(vh - cardH - 12, box.top)), left: right };
  const left = box.left - PAD - 10 - CARD_W;
  if (left > 12) return { top: Math.max(12, Math.min(vh - cardH - 12, box.top)), left };
  return { top: vh - cardH - 12, left: clampLeft(vw - CARD_W - 12) };
}

export function Tour({ steps, onTab, onStep, onClose }: Props) {
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [cardH, setCardH] = useState(180);
  const step = steps[i]!;
  const last = i === steps.length - 1;
  // A popup opened from the highlighted area (a hero's popup, a picker's list): the tour steps out of its way.
  const [popup, setPopup] = useState(false);
  // Something was changed in the highlighted area on a "try it" step: Next lights up to move on.
  const [tried, setTried] = useState(false);
  useEffect(() => {
    setTried(false);
    if (!step.interactive || !step.target) return;
    const onChange = (e: Event) => {
      const t = e.target as Element | null;
      if (t?.closest?.(`[data-tour="${step.target}"], .dialog-backdrop, .ps-pop`)) setTried(true);
    };
    document.addEventListener('change', onChange, true);
    document.addEventListener('input', onChange, true);
    return () => {
      document.removeEventListener('change', onChange, true);
      document.removeEventListener('input', onChange, true);
    };
  }, [i, step.interactive, step.target]);
  const card = useRef<HTMLDivElement>(null);

  // Show the step's tab, then find its area (once the tab has drawn) and keep the highlight on it while the
  // page scrolls or resizes. A timer, not animation frames: those pause in a background tab.
  useEffect(() => {
    if (step.tab) onTab(step.tab);
    onStep?.(step);
    // Every step scrolls its area into view itself, whatever the page's scroll was (user, 2026-12-12): centred
    // when it fits, else its top at the top (under the phones' menu bar). Tabs and boxes can still shift as they
    // draw, so for the first second it checks again and scrolls back if the area has moved out of view.
    const shownAt = Date.now();
    let scrolls = 0;
    const measure = () => {
      const el = step.target ? document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`) : null;
      if (el && (scrolls === 0 || (Date.now() - shownAt < 1000 && scrolls < 4 && !inView(el)))) {
        scrolls++;
        scrollToArea(el);
      }
      const r = el?.getBoundingClientRect();
      setBox((old) => {
        const next = r && r.width > 0 ? { top: r.top, left: r.left, width: r.width, height: Math.min(r.height, window.innerHeight - 24) } : null;
        return JSON.stringify(old) === JSON.stringify(next) ? old : next;
      });
      setPopup(!!step.interactive && !!document.querySelector('.dialog-backdrop, .ps-pop, .menu[role="menu"]'));
    };
    measure();
    const timer = window.setInterval(measure, 150);
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i]);

  useLayoutEffect(() => {
    if (card.current) setCardH(card.current.offsetHeight);
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Typing in the highlighted area isn't a tour key.
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
      // Escape closes a popup opened during a "try it" step, not the tour.
      if (document.querySelector('.dialog-backdrop, .ps-pop')) return;
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') setI((n) => Math.min(steps.length - 1, n + 1));
      else if (e.key === 'ArrowLeft') setI((n) => Math.max(0, n - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, steps.length]);

  const pos = placeCard(box, cardH);
  return (
    <div className={`tour${popup ? ' popup-open' : ''}`} role="dialog" aria-modal="true" aria-label="Tutorial">
      {/* Catches clicks so the page doesn't change under the tour (around the area only, on "try it" steps). */}
      {popup ? null : box && step.interactive ? (
        <>
          <div className="tour-block" style={{ top: 0, left: 0, right: 0, height: Math.max(0, box.top - PAD) }} />
          <div className="tour-block" style={{ top: box.top + box.height + PAD, left: 0, right: 0, bottom: 0 }} />
          <div className="tour-block" style={{ top: box.top - PAD, left: 0, width: Math.max(0, box.left - PAD), height: box.height + 2 * PAD }} />
          <div className="tour-block" style={{ top: box.top - PAD, left: box.left + box.width + PAD, right: 0, height: box.height + 2 * PAD }} />
        </>
      ) : (
        <div className={`tour-dim${box ? '' : ' full'}`} />
      )}
      {box && !popup && <div className="tour-spot" style={{ top: box.top - PAD, left: box.left - PAD, width: box.width + 2 * PAD, height: box.height + 2 * PAD }} />}
      <div ref={card} className="tour-card panel" style={{ top: pos.top, left: pos.left, width: CARD_W }}>
        <div className="small muted">
          {i + 1} / {steps.length}
        </div>
        <h2>{step.title}</h2>
        <p className="small">{step.text}</p>
        {step.interactive && <p className="small muted tour-try">{tried ? '✓ Saved. Change more, or press Next.' : `Try it: ${step.target === 'topbar.settings' ? 'click the gear' : 'click and type in the highlighted box'}, then press Next.`}</p>}
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <button className="small" onClick={onClose}>
            Skip tour
          </button>
          <span className="row">
            {i > 0 && <button onClick={() => setI(i - 1)}>Back</button>}
            <button className={`primary${tried && !popup ? ' tour-ready' : ''}`} onClick={() => (last ? onClose() : setI(i + 1))}>
              {last ? 'Done' : 'Next'}
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}

/** The tour of the whole app, tab by tab. */
export const APP_TOUR: TourStep[] = [
  { tab: 'bag', title: 'Welcome!', text: 'This tour walks you through every part of the simulator, tab by tab, and lets you fill in your profile on the way. It takes a few minutes, and you can skip it at any time (or press Escape).' },
  { target: 'sidebar', title: 'The sidebar', text: 'Profile is your account. The first list picks the game mode (Chapters, Arena, Raid, Endless Tower, Double Up, Testing), the second one the page: Build (make a bag), Battle (fight it) or Optimize (let the simulator improve it). Developer at the bottom has the Item editor and Data, for fixing game data.' },
  { tab: 'profile', target: 'profile.heroes', interactive: true, title: 'Your heroes', text: "Start here: pick the stars of every hero you own. Click a hero to enter its Dragon's Blessings (or read them from a screenshot) and skill links. All of this is your account: it saves itself and counts in every build." },
  { tab: 'profile', target: 'profile.pets', interactive: true, title: 'Pets', text: 'Set the stars of the pets you own. A build picks which ones it brings.' },
  { tab: 'profile', target: 'profile.skins', interactive: true, title: 'Skins', text: 'Set the stars of the skins you own. A build brings up to 2 of their skills.' },
  { tab: 'profile', target: 'profile.auras', interactive: true, title: 'Auras', text: 'Set the stars of the auras you own: their bonuses add to every build.' },
  { tab: 'bag', target: 'battle.build', interactive: true, title: 'Your builds', text: "The Temp build is a scratch build for trying things: it isn't in your list until you Save it under a name. Saving asks which game mode it's for: that mode's builds come first in the list. There, the pencil renames a build or changes its mode, the green arrow saves what you're editing over it and the red bin deletes it. The list / grid toggle beside the list shows each build's bag. Export gives you a short code to share a build; Import opens a code someone gave you." },
  { tab: 'bag', target: 'battle.hero', interactive: true, title: 'Hero and blessings', text: 'Pick the hero for this build. Its blessings (up to 5) are the ones from your Profile.' },
  { tab: 'bag', target: 'battle.gear', interactive: true, title: 'Gear', text: 'Choose your weapon, shield, rings and gloves with their rarity and tier, and each piece goes in the bag by itself. Place all gear in the Bag box puts back any you took out.' },
  { tab: 'bag', target: 'battle.pets', interactive: true, title: 'Pets', text: "Up to 3 of your pets. The power switch on a pet's picture turns its skill on or off; every run has 5 points for them, counted in the box's title." },
  { tab: 'bag', target: 'battle.skins', interactive: true, title: 'Skins', text: 'The skin skills this hero can use: bring up to 2. Open one to mark its quest as done in the run, or to force the skill on.' },
  { tab: 'bag', target: 'battle.items', interactive: true, title: 'Items', text: 'Find items by name, class, hero or tag, and sort them by name, value or rarity (hover Rarity for one rarity only). Click an item to put it straight in the first free spot, or drag it. The Starting equipment tab has what your hero can bring.' },
  { tab: 'bag', target: 'battle.bag', interactive: true, title: 'The bag', text: "Click an item to select it, click it again (or press space) to rotate it, use the arrows to move it; space also turns an item while you drag it. Hover over any item to see its numbers in the Item box; the pin keeps one there to compare. Drag items to the storage beside the bag while you rearrange; drag one out of the Bag box to remove it. Bag picks your class's bag size." },
  { tab: 'bag', target: 'battle.checks', title: 'Checks', text: "This pill counts the build's errors and warnings (overlaps, too much starting equipment, missing values). Click it to see the list (Fix all solves what it can; where there are several ways, you pick), plus a note when the game data it uses isn't confirmed in game yet." },
  { tab: 'battle', target: 'battle.mode', title: 'Battle', text: 'The Battle page of the mode you picked in the sidebar. Chapters: pick a chapter and one of its enemies. Arena: your build against another build. Raid: 15 s against the raid boss, scored by your damage. Testing: set up anything, or hit a target dummy to see your damage per second.' },
  { tab: 'battle', target: 'battle.me', title: 'Battle: you', text: "Your bag, with its hero, blessings, gear, pets, skins and auras. Edit opens it on the Build page. Drag items to try another arrangement here, or add some (Keep it or Undo). Detailed stats shows every stat and every item's numbers." },
  { tab: 'battle', target: 'battle.stats', interactive: true, title: 'Your stats', text: "Type HP, ATK and Block exactly as the game's Stat Details screen shows them. You only do this once: they're the same in every build, and everything else (Crit, Haste, DMG bonuses) comes from your gear, blessings and auras." },
  { tab: 'battle', target: 'battle.opponent', title: 'Battle: the opponent', text: "Who you fight: a build in the Arena (click its hero, gear, pets … to change them right there), the raid boss, or a chapter enemy (chapters' enemies aren't entered yet, so you pick a stand-in)." },
  { tab: 'battle', target: 'battle.fight', title: 'Fight', text: "Press Run battle; set Runs above 1 for a win rate. Switch on Animations beside it to watch the fight. Your breakdown and the opponent's show side by side." },
  { tab: 'optimize', target: 'optimize.settings', title: 'Optimize', text: 'Made for each mode: Arena beats the saved builds you tick, Chapters beats the enemy from its Battle page, Raid looks for the most damage. Press Run and it tries moves, rotations and item swaps, and keeps the best build.' },
  { tab: 'editor', target: 'editor.head', title: 'Item editor', text: 'Fix or add game data: item shapes and dots, stats and effects. Monster items are for giving a typed-in enemy a bag.' },
  { tab: 'data', target: 'data.about', title: 'Data', text: "What the simulator loaded: problems, entries not confirmed in game yet, and every correction to the wiki's numbers." },
  { tab: 'bag', target: 'sidebar.account', title: 'Back up your account', text: 'Your saves live in this browser. Export account downloads everything as one file; Import account brings it back on any browser or computer. Both are in the sidebar.' },
  { tab: 'bag', target: 'topbar.settings', interactive: true, title: 'Make it yours', text: 'Almost everything can be changed in the settings: colours, text size, how many items fit in a row, what a click on an item does, how items look and turn, animations and keyboard shortcuts. Click the gear to look around; there you can also see the main choices one by one, with moving examples.' },
  { tab: 'bag', target: 'sidebar.tutorial', title: "That's it!", text: 'You can take this tour again any time with the Tutorial button in the sidebar.' },
];

/** The height of the phones' menu bar, which stays at the top: an area under it isn't really in view. */
const barHeight = () => document.querySelector<HTMLElement>('.phone-bar')?.offsetHeight ?? 0;

/** The area is all in view (or, if taller than the window, its top is). */
export function inView(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  const top = barHeight() + 4;
  if (r.height > window.innerHeight - top) return r.top >= top - 1 && r.top < window.innerHeight / 2;
  return r.top >= top - 1 && r.bottom <= window.innerHeight + 1;
}

/** Scroll the page (and any scrolling box around the area) so the area shows: centred if it fits, else its top. */
export function scrollToArea(el: HTMLElement) {
  const top = barHeight() + PAD + 8;
  el.style.scrollMarginTop = `${top}px`;
  const fits = el.getBoundingClientRect().height <= (window.innerHeight - top) * 0.85;
  el.scrollIntoView?.({ block: fits ? 'center' : 'start' });
}
