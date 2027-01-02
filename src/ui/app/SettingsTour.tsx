/** The tour of the settings: one choice at a time, each shown as a small moving picture (Discord suggestion, 2027-01-01). A click sets it at once. */
import { type CSSProperties, type ReactNode, useState } from 'react';
import { Dialog } from '../components/Dialog';
import { DOT_SHAPES, type DotShape, RARITY_LOOKS, type Settings, setSettings } from '../settings';
import { DOT_LABEL } from './SettingsDialog';
import { imageUrl } from '../staticData';

/** Real pictures for the examples: an Epic item of one tile, a long one to see it turn, and gear. */
const PICS = { item: imageUrl('items/blood_stone.png'), long: imageUrl('items/flame_sword.png'), gear: imageUrl('gear/natures_ring.png') };

interface Choice {
  label: string;
  set: Partial<Settings>;
  on: boolean;
  demo: ReactNode;
}
interface Step {
  title: string;
  text: string;
  choices: Choice[];
}

const Cursor = () => (
  <svg className="st-cursor" viewBox="0 0 12 18" aria-hidden="true">
    <path d="M1 1v13l3.2-2.8L6.4 17l2.4-1-2.2-5.4H11z" />
  </svg>
);
/** A list with one item at the left, a small bag at the right. */
const ListAndBag = ({ kind, pic, children }: { kind: string; pic: string; children?: ReactNode }) => (
  <div className={`st-demo st-click ${kind}`}>
    <span className="st-tile">
      <img src={pic} alt="" />
    </span>
    <span className="st-bag" />
    <img className="st-mover" src={pic} alt="" />
    {children}
    <Cursor />
  </div>
);
const Details = () => (
  <span className="st-details">
    <i />
    <i />
    <i />
  </span>
);

/** The choices as they stand; `phone` leaves out the ones that need a mouse. */
function stepsOf(s: Settings, heroes: readonly string[], phone: boolean): Step[] {
  const theme = (light: boolean): Choice => ({
    label: light ? 'Light' : 'Dark',
    set: { lightTheme: light, themeColors: null },
    on: !s.themeColors && s.lightTheme === light,
    demo: (
      <div className={`st-demo st-theme ${light ? 'light' : 'dark'}`}>
        <span className="st-side" />
        <span className="st-page">
          <i />
          <b />
          <i />
        </span>
      </div>
    ),
  });
  const size = (label: string, app: number): Choice => ({
    label,
    set: { fontScale: { ...s.fontScale, app } },
    on: s.fontScale.app === app,
    demo: (
      <div className="st-demo st-size">
        <span style={{ fontSize: `${(13 * app) / 100}px` }}>Deals 120 DMG</span>
      </div>
    ),
  });
  const click = (label: string, itemClick: Settings['itemClick']): Choice => ({
    label,
    set: { itemClick },
    on: s.itemClick === itemClick,
    demo: (
      <ListAndBag kind={itemClick} pic={PICS.item}>
        {itemClick === 'none' && <Details />}
      </ListAndBag>
    ),
  });
  const details = (label: string, itemDetails: Settings['itemDetails']): Choice => ({
    label,
    set: { itemDetails },
    on: s.itemDetails === itemDetails,
    demo: (
      <div className={`st-demo st-click details-${itemDetails}`}>
        <span className="st-tile">
          <img src={PICS.item} alt="" />
        </span>
        <Details />
        <Cursor />
      </div>
    ),
  });
  const LOOK = { full: 'Full background', ring: 'Ring', none: 'Nothing' };
  /** An item between an empty slot and another item, with a dot on each. */
  const dots = (label: string, shape: DotShape, percent: number, set: Partial<Settings>, on: boolean): Choice => ({
    label,
    set,
    on,
    demo: (
      <div className="st-demo st-dots" data-dots={shape} style={{ ['--dot' as string]: percent / 100 } as CSSProperties}>
        <span>
          <i className="dot empty" />
        </span>
        <span>
          <img src={PICS.gear} alt="" />
        </span>
        <span>
          <img src={PICS.item} alt="" />
          <i className="dot touches" />
        </span>
      </div>
    ),
  });
  const turn = (animateRotation: boolean): Choice => ({
    label: animateRotation ? 'Smoothly' : 'At once',
    set: { animateRotation },
    on: s.animateRotation === animateRotation,
    demo: (
      <div className={`st-demo st-turn ${animateRotation ? 'smooth' : 'jump'}`}>
        <img src={PICS.long} alt="" />
      </div>
    ),
  });
  // Both kinds of items at once; each on its own, and the ones while dragging, are in the settings.
  const pivot = (label: string, to: Settings['placedOtherPivot']): Choice => ({
    label,
    set: { placedSquarePivot: to, placedOtherPivot: to },
    on: s.placedSquarePivot === to && s.placedOtherPivot === to,
    demo: (
      <div className={`st-demo st-pivot ${to}`}>
        <span className="st-stick">
          <img src={PICS.long} alt="" />
        </span>
        {to === 'cursor' ? <Cursor /> : <b className="st-pin" />}
      </div>
    ),
  });
  const slide = (animatePlacing: boolean): Choice => ({
    label: animatePlacing ? 'Slide into place' : 'Appear at once',
    set: { animatePlacing },
    on: s.animatePlacing === animatePlacing,
    demo: (
      <div className={`st-demo st-drop ${animatePlacing ? 'smooth' : 'jump'}`}>
        <span className="st-bag" />
        <img src={PICS.item} alt="" />
      </div>
    ),
  });
  const battle = (battleAnimations: boolean): Choice => ({
    label: battleAnimations ? 'Play the fight' : 'Only the result',
    set: { battleAnimations },
    on: s.battleAnimations === battleAnimations,
    demo: battleAnimations ? (
      <div className="st-demo st-fight">
        {heroes.slice(0, 2).map((h, i) => (
          <span key={i} className={i ? 'foe' : 'me'}>
            <img src={h} alt="" />
            <i />
          </span>
        ))}
      </div>
    ) : (
      <div className="st-demo st-result">
        <b>Won</b>
        <span>24.6 s</span>
      </div>
    ),
  });
  return [
    { title: 'Colours', text: 'Your own colours are in the settings too.', choices: [theme(false), theme(true)] },
    { title: 'Text size', text: 'Any size from 70% to 150% is in the settings.', choices: [size('Small', 90), size('Normal', 100), size('Large', 115)] },
    ...(phone
      ? []
      : [
          { title: 'A click on an item', text: 'What a click in the item list does. Ctrl+click and Shift+click do the other two.', choices: [click('Into the bag', 'place'), click('On the cursor', 'hold'), click('Show only', 'none')] },
          { title: 'Item details', text: 'When the Item box shows what an item does.', choices: [details('On hover', 'hover'), details('Only on click', 'click')] },
        ]),
    {
      title: 'Rarity colour',
      text: 'How the rarity shows behind items and gear.',
      choices: RARITY_LOOKS.map((look) => ({
        label: LOOK[look],
        set: { itemLook: look, gearLook: look },
        on: s.itemLook === look && s.gearLook === look,
        demo: (
          <div className={`st-demo st-rarity ${look}`}>
            {[PICS.item, PICS.gear].map((p, i) => (
              <span key={i} style={{ ['--rc' as string]: `var(--r-${i ? 'mythic' : 'epic'})` } as CSSProperties}>
                <img src={p} alt="" />
              </span>
            ))}
          </div>
        ),
      })),
    },
    { title: 'Dot shape', text: 'The dots (sockets) show what an item reaches.', choices: DOT_SHAPES.map((shape) => dots(DOT_LABEL[shape], shape, s.dotSize, { dotShape: shape }, s.dotShape === shape)) },
    { title: 'Dot size', text: 'Any size from 60% to 160% is in the settings.', choices: ([['Small', 75], ['Normal', 100], ['Large', 140]] as const).map(([label, size]) => dots(label, s.dotShape, size, { dotSize: size }, s.dotSize === size)) },
    { title: 'Turning items', text: 'How an item in the bag turns.', choices: [turn(false), turn(true)] },
    { title: 'What stays in place', text: 'When an item turns. More in the settings.', choices: [pivot('Top-left corner', 'top-left'), pivot('Its centre', 'center'), pivot(phone ? 'The tile you tap' : 'The tile you click', 'cursor')] },
    { title: 'Dropped items', text: 'When you let go of an item over the bag.', choices: [slide(false), slide(true)] },
    { title: 'Battle animations', text: 'What a battle shows when it has run.', choices: [battle(false), battle(true)] },
  ];
}

export function SettingsTour({ settings, heroes, phone, onClose }: { settings: Settings; /** Pictures of heroes, for the fight. */ heroes: readonly string[]; phone: boolean; onClose: () => void }) {
  const [at, setAt] = useState(0);
  const steps = stepsOf(settings, heroes, phone);
  const step = steps[at]!;
  const last = at === steps.length - 1;
  return (
    <Dialog
      title="Tour of the settings"
      className="settings-tour"
      cancelLabel="Close"
      onCancel={onClose}
      actions={[
        { label: last ? 'Done' : 'Next', kind: 'primary', onClick: () => (last ? onClose() : setAt(at + 1)) },
        { label: 'Back', disabled: at === 0, onClick: () => setAt(at - 1) },
      ]}
    >
      <div className="st-head">
        <h3>{step.title}</h3>
        <span className="small muted">
          {at + 1} / {steps.length}
        </span>
      </div>
      <p className="small muted st-text">{step.text}</p>
      <div key={at} className="st-choices" role="radiogroup" aria-label={step.title}>
        {step.choices.map((c) => (
          <button key={c.label} role="radio" aria-label={c.label} aria-checked={c.on} className={c.on ? 'st-choice active' : 'st-choice'} onClick={() => setSettings(c.set)}>
            {c.demo}
            <span className="st-label">{c.label}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
