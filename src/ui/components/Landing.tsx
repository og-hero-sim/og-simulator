/** The landing page: shown on a first visit until one of its buttons is picked; the name in the sidebar brings it back. */
import { navIcon } from '../assets';
import { SiteFooter } from './SiteFooter';
import { forget, remember, remembered } from '../remember';

const KEY = 'og-sim/guide-done';

export const guideDone = {
  get: (): boolean => remembered(KEY) === '1',
  set: (done: boolean) => (done ? remember(KEY, '1') : forget(KEY)),
};

interface Props {
  /** The heroes whose pictures stand at the top. */
  heroes: { name: string; icon: string }[];
  /** The account owns no heroes yet. */
  empty: boolean;
  onProfile: () => void;
  /** Ask to start the guided tour. */
  onTour: () => void;
  /** Go through the settings with examples first (Discord suggestion, 2027-01-01). */
  onSettings: () => void;
  onClose: () => void;
}

const PARTS: { icon: Parameters<typeof navIcon>[0]; name: string; text: string }[] = [
  { icon: 'bag', name: 'Build', text: 'Put items in the bag, or read it from a game screenshot.' },
  { icon: 'battle', name: 'Battle', text: 'Fight monsters, bosses and other builds, and see the damage of every item.' },
  { icon: 'optimize', name: 'Optimize', text: 'Finds better spots and items for your build.' },
  { icon: 'puzzle', name: 'Puzzle', text: 'A daily arena puzzle, and the best build of every league.' },
];

/** What the simulator is, before anything else (Discord suggestion, 2026-12-30). The name in the sidebar brings it back. */
export function LandingPage({ heroes, empty, onProfile, onTour, onSettings, onClose }: Props) {
  return (
    <section className="landing" aria-label="What this is">
      <div className="landing-in">
        <div className="landing-heroes" aria-hidden="true">
          {heroes.map((h) => (
            <img key={h.name} src={h.icon} alt="" />
          ))}
        </div>
        <h1>OG Backpack Simulator</h1>
        <p className="landing-what">Try your Overgeared Hero bag here before you spend coins in the game.</p>
        <div className="landing-go">
          <button className="primary" onClick={onClose}>
            Open the simulator
          </button>
          <button onClick={onTour}>Take the tour</button>
          <button onClick={onSettings}>Choose my settings</button>
          {empty && <button onClick={onProfile}>Add my heroes</button>}
        </div>
        <ul className="landing-parts">
          {PARTS.map((p) => (
            <li key={p.name} className="panel">
              <img src={navIcon(p.icon)} alt="" aria-hidden="true" className={p.icon === 'optimize' ? 'white' : undefined} />
              <b>{p.name}</b>
              <span className="small muted">{p.text}</span>
            </li>
          ))}
        </ul>
        <p className="small muted landing-saves">Free, with no account. Your builds stay in this browser: Export account makes a backup.</p>
        <SiteFooter />
      </div>
    </section>
  );
}
