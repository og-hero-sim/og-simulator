/** First-run guide: how to get from an empty account to a battle. Shown until dismissed; the "?" button brings it back. */

const KEY = 'og-sim/guide-done';

export const guideDone = {
  get: (): boolean => {
    try {
      return localStorage.getItem(KEY) === '1';
    } catch {
      return false;
    }
  },
  set: (done: boolean) => {
    try {
      if (done) localStorage.setItem(KEY, '1');
      else localStorage.removeItem(KEY);
    } catch {
      /* a convenience only */
    }
  },
};

interface Props {
  /** The account owns no heroes yet. */
  empty: boolean;
  /** "This browser" or the project's files: where saves go. */
  savedIn: string;
  onProfile: () => void;
  /** Ask to start the guided tour. */
  onTour: () => void;
  onClose: () => void;
}

export function Guide({ empty, savedIn, onProfile, onTour, onClose }: Props) {
  return (
    <section className="panel guide" aria-label="How to use the simulator">
      <div className="panel-head">
        <h2>How to use the simulator</h2>
        <button aria-label="Close the guide" onClick={onClose}>
          ✕
        </button>
      </div>
      <p className="small">It plays your backpack the way the game does, so you can try builds and enemies before you spend coins. New here? The tour shows you every part and lets you fill in your profile on the way.</p>
      <ol className="small">
        <li>
          <b>Profile tab:</b> tick the heroes you own and set their stars and blessings (<b>From screenshot</b> reads the blessings from the game's Dragon's Blessing screen), then the stars of your pets, skins and auras. You only do this once: it
          counts for every build.
        </li>
        <li>
          <b>Build, left:</b> pick this build's hero, gear, pets and skins.
        </li>
        <li>
          <b>Build, right:</b> click an item to put it in the bag, or drag it. Click it in the bag to select it, and click again to turn it. Hover over it to
          see what it does and what it's worth. The <b>Starting equipment</b> tab lists what your hero can bring.
        </li>
        <li>
          <b>Battle</b> (under a mode in the sidebar): type your HP, ATK and Block from the game's Stat Details screen (once; they count for every build), pick an opponent and press{' '}
          <b>Run battle</b>.
        </li>
        <li>
          <b>Build box</b> (top): the Temp build is for trying things; <b>Save</b> it under a name to keep it. Saves are kept in {savedIn}. <b>Export account</b> (in the
          sidebar) downloads everything as a backup you can import later.
        </li>
      </ol>
      <div className="row">
        <button className="primary" onClick={onTour}>
          Take the tour
        </button>
        {empty && <button onClick={onProfile}>Start in the Profile tab</button>}
        <button onClick={onClose}>Got it</button>
      </div>
    </section>
  );
}
