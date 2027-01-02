/** The Settings window. */
import { Fragment } from 'react';
import { Dialog } from '../components/Dialog';
import { NumInput } from '../components/NumInput';
import { ANCHORS, DEFAULT_LINK_COLOR, DEFAULT_SETTINGS, DEFAULT_THEME_COLORS, DEFAULT_WARN_COLORS, DOT_MAX, DOT_MIN, DOT_SHAPES, type DotShape, FONT_AREAS, FONT_MAX, FONT_MIN, type FontScale, ITEM_CLICKS, type ItemClick, MESSAGE_PLACES, RARITY_LOOKS, type RarityLook, type Settings, luminance, otherClicks, setSettings } from '../settings';
import { ColorField } from './ColorField';
import { KeybindsCard } from './KeybindsCard';
import { PHONE, useMedia } from '../useMedia';
import { ShareSettingsCard } from './ShareSettingsCard';

const ITEM_CLICK_LABEL: Record<ItemClick, string> = { place: 'Into the bag', hold: 'On the cursor', none: 'Show only' };
export const DOT_LABEL: Record<DotShape, string> = { circle: 'Circle', square: 'Square', diamond: 'Diamond' };
/** The Text size sliders' names (user, 2026-12-12). */
const FONT_LABEL: Record<keyof FontScale, string> = { app: 'Everything', sidebar: 'Sidebar', item: 'Item details', battle: 'Battle page' };

/** Every setting in one window; `onTour` shows the main ones one at a time, with examples. */
export function SettingsDialog({ settings, onTour, onClose }: { settings: Settings; onTour: () => void; onClose: () => void }) {
  const phone = useMedia(PHONE);
  const NAMES: Record<string, string> = {
    cursor: 'around the cursor',
    center: 'around its centre',
    'top-left': 'keep top-left corner',
    'top-right': 'keep top-right corner',
    'bottom-left': 'keep bottom-left corner',
    'bottom-right': 'keep bottom-right corner',
  };
  const pivot = (key: 'squarePivot' | 'otherPivot' | 'placedSquarePivot' | 'placedOtherPivot', label: string) => (
    <label className="row small settings-pivot">
      <span className="muted">{label}</span>
      <select aria-label={label} value={settings[key]} onChange={(e) => setSettings({ [key]: e.target.value } as Partial<Settings>)}>
        {['cursor', ...ANCHORS].map((v) => (
          <option key={v} value={v}>
            {v === 'cursor' && key.startsWith('placed') ? 'around the tile you click' : NAMES[v]}
          </option>
        ))}
      </select>
    </label>
  );
  const LOOKS: Record<RarityLook, string> = { full: 'full background', ring: 'ring', none: 'nothing' };
  const percent = (key: keyof Settings, label: string, disabled: boolean, shown = label) => (
    <label className="row small">
      <span className="muted">{shown}</span>
      <NumInput
        min={0}
        max={100}
        step={5}
        aria-label={label}
        disabled={disabled}
        value={settings[key] as number}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(v)) setSettings({ [key]: Math.max(0, Math.min(100, Math.round(v))) } as Partial<Settings>);
        }}
        style={{ width: 56 }}
      />
      %
    </label>
  );
  const rarity = (kind: 'item' | 'gear', label: string) => {
    const look = settings[`${kind}Look`];
    return (
      <div className="settings-rarity">
        <label className="row small settings-pivot">
          <span className="muted">{label}</span>
          <select aria-label={`${label}: rarity colour`} value={look} onChange={(e) => setSettings({ [`${kind}Look`]: e.target.value } as Partial<Settings>)}>
            {RARITY_LOOKS.map((v) => (
              <option key={v} value={v}>
                {LOOKS[v]}
              </option>
            ))}
          </select>
        </label>
        <div className="row" style={{ gap: 12 }}>
          {percent(`${kind}Opacity`, `${label}: opacity`, look === 'none', 'opacity')}
          {percent(`${kind}SelectedOpacity`, `${label}: opacity when selected`, look === 'none', 'selected')}
        </div>
      </div>
    );
  };
  const theme = settings.themeColors ? 'custom' : settings.lightTheme ? 'light' : 'dark';
  const colors = settings.themeColors ?? DEFAULT_THEME_COLORS;
  const color = (key: 'base' | 'accent', label: string) => <ColorField label={label} value={colors[key]} onChange={(v) => setSettings({ themeColors: { ...colors, [key]: v } })} />;
  const warnDefaults = DEFAULT_WARN_COLORS[theme === 'light' || (theme === 'custom' && luminance(colors.base) > 0.45) ? 'light' : 'dark'];
  const warns = settings.warnColors ?? warnDefaults;
  const warnColor = (key: 'warn' | 'error', label: string) => <ColorField label={label} value={warns[key]} onChange={(v) => setSettings({ warnColors: { ...warns, [key]: v } })} />;
  return (
    <Dialog title="Settings" onCancel={onClose} actions={[]} className="settings-dialog" cancelLabel="Close">
      <button className="small settings-tour-go" onClick={onTour}>
        Show me the choices one by one
      </button>
      <div className="settings-grid">
        <section className="settings-card" aria-label="Look">
          <h3>Look</h3>
          <div className="seg" role="radiogroup" aria-label="Theme">
            {(['dark', 'light', 'custom'] as const).map((t) => (
              <button
                key={t}
                role="radio"
                aria-checked={theme === t}
                className={theme === t ? 'active' : ''}
                onClick={() => setSettings(t === 'dark' ? { lightTheme: false, themeColors: null } : t === 'light' ? { lightTheme: true, themeColors: null } : { themeColors: colors })}
              >
                {t === 'dark' ? 'Dark' : t === 'light' ? 'Light' : 'My colours'}
              </button>
            ))}
          </div>
          {theme === 'custom' && (
            <div className="row" style={{ gap: 14, marginTop: 8 }}>
              {color('base', 'Background')}
              {color('accent', 'Highlight')}
              <button className="small" onClick={() => setSettings({ themeColors: { ...DEFAULT_THEME_COLORS } })}>
                Reset
              </button>
            </div>
          )}
          {/* The owner, 2026-12-28: top right unless changed. */}
          <div className="row small" style={{ marginTop: 8, gap: 8 }}>
            <span className="muted">Messages</span>
            <div className="seg" role="radiogroup" aria-label="Where messages show">
              {MESSAGE_PLACES.map((v) => (
                <button key={v} role="radio" aria-checked={settings.messagePlace === v} className={settings.messagePlace === v ? 'active' : ''} onClick={() => setSettings({ messagePlace: v })}>
                  {{ 'top-right': 'Top right', 'bottom-right': 'Bottom right', bottom: 'Bottom middle' }[v]}
                </button>
              ))}
            </div>
          </div>
          {/* Warning colours (user, 2026-12-12). */}
          <div className="row warn-colors" style={{ gap: 14, marginTop: 8 }}>
            {warnColor('warn', 'Warnings')}
            {warnColor('error', 'Errors')}
            {settings.warnColors && (
              <button className="small" onClick={() => setSettings({ warnColors: null })}>
                Reset
              </button>
            )}
          </div>
          {/* Advanced colours (user, 2026-12-13): recolour any part of the site, behind a warning. */}
          <div className="advanced-colors" style={{ marginTop: 8 }}>
            <div className="small warn">
              ⚠ Advanced colours let you recolour any part of the site. It goes deep: it's easy to make text hard to read. Undo and Reset all are always on the colour bar.
            </div>
            <div className="row" style={{ gap: 8, marginTop: 4 }}>
              <button
                className="small"
                onClick={() => {
                  setSettings({ colorEdit: true });
                  onClose();
                }}
              >
                Start colour mode
              </button>
              {settings.colorRules.length > 0 && (
                <>
                  <span className="small muted">{settings.colorRules.length} change{settings.colorRules.length === 1 ? '' : 's'}</span>
                  <button className="small" onClick={() => setSettings({ colorRules: [] })}>
                    Reset all
                  </button>
                </>
              )}
            </div>
          </div>
          {/* Third colour: skill-link slots (user, 2026-12-13). */}
          <div className="row" style={{ gap: 14, marginTop: 8 }}>
            <ColorField label="Skill links" value={settings.linkColor ?? DEFAULT_LINK_COLOR} onChange={(v) => setSettings({ linkColor: v })} />
            {settings.linkColor && (
              <button className="small" onClick={() => setSettings({ linkColor: null })}>
                Reset
              </button>
            )}
          </div>
        </section>
        <section className="settings-card" aria-label="Text size">
          <h3 title="The whole app, then the sidebar, item details and the Battle page on top of it">
            Text size
            {FONT_AREAS.some((k) => settings.fontScale[k] !== 100) && (
              <button className="link small" style={{ marginLeft: 8 }} onClick={() => setSettings({ fontScale: { ...DEFAULT_SETTINGS.fontScale } })}>
                Reset
              </button>
            )}
          </h3>
          <div className="font-sliders small">
            {FONT_AREAS.map((k) => (
              <Fragment key={k}>
                <span className="muted">{FONT_LABEL[k]}</span>
                <input
                  type="range"
                  min={FONT_MIN}
                  max={FONT_MAX}
                  step={5}
                  aria-label={`Text size: ${FONT_LABEL[k]}`}
                  value={settings.fontScale[k]}
                  onChange={(e) => setSettings({ fontScale: { ...settings.fontScale, [k]: Number(e.target.value) } })}
                />
                <span className="fs-val">{settings.fontScale[k]}%</span>
              </Fragment>
            ))}
          </div>
        </section>
        <section className="settings-card" aria-label="Item list">
          <h3>Item list</h3>
          {/* Tester, 2026-12-14: a click can place the item, put it on the cursor, or do nothing; Ctrl / Shift do the other two. */}
          <div className="small muted settings-sub">A click on an item</div>
          <div className="seg" role="radiogroup" aria-label="Click on an item">
            {ITEM_CLICKS.map((m) => (
              <button key={m} role="radio" aria-checked={settings.itemClick === m} className={settings.itemClick === m ? 'active' : ''} onClick={() => setSettings({ itemClick: m })}>
                {ITEM_CLICK_LABEL[m]}
              </button>
            ))}
          </div>
          <div className="small muted" style={{ marginTop: 4 }}>
            Ctrl+click: {ITEM_CLICK_LABEL[otherClicks(settings.itemClick)[0]].toLowerCase()} · Shift+click: {ITEM_CLICK_LABEL[otherClicks(settings.itemClick)[1]].toLowerCase()}
          </div>
          <div className="small muted settings-sub">Item details show</div>
          <div className="seg" role="radiogroup" aria-label="Item details show">
            {(['hover', 'click'] as const).map((m) => (
              <button key={m} role="radio" aria-checked={settings.itemDetails === m} className={settings.itemDetails === m ? 'active' : ''} onClick={() => setSettings({ itemDetails: m })}>
                {m === 'hover' ? 'On hover' : 'Only on click'}
              </button>
            ))}
          </div>
          <label className="check-line small" style={{ marginTop: 8 }} title='Abbreviations like "hb" for Hunter&apos;s Bow, and nicknames like "BBB" or "Zerk"'>
            <input type="checkbox" checked={settings.abbrevSearch} onChange={(e) => setSettings({ abbrevSearch: e.target.checked })} />
            <span>Abbreviations and nicknames</span>
          </label>
          {!phone && (
            <label className="check-line small" title="For boxes you arranged yourself, with Item details as a box of its own: the last item stays in it">
              <input type="checkbox" checked={settings.keepDetails} onChange={(e) => setSettings({ keepDetails: e.target.checked })} />
              <span>Item details in their own box stay after a click away</span>
            </label>
          )}
          {/* Phones have no keys to press (owner, 2026-12-28: no keyboard numbers on phones). */}
          {!phone && (
            <label className="check-line small" title="The next click puts the item down">
              <input type="checkbox" checked={settings.numberKeys} onChange={(e) => setSettings({ numberKeys: e.target.checked })} />
              <span>Keys 1 to 0 pick up the first ten items</span>
            </label>
          )}
        </section>
        <section className="settings-card" aria-label="Animations">
          <h3>Animations</h3>
          <label className="check-line small">
            <input type="checkbox" checked={settings.animateRotation} onChange={(e) => setSettings({ animateRotation: e.target.checked })} />
            <span>Show items turning</span>
          </label>
          <label className="row small" style={{ marginTop: 4 }}>
              <span className="muted">Turn time</span>
              <NumInput
                min={0}
                max={2000}
                step={25}
                aria-label="Turn time (ms)"
                disabled={!settings.animateRotation}
                value={settings.rotationMs}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (e.target.value !== '' && Number.isFinite(v)) setSettings({ rotationMs: Math.max(0, Math.min(2000, Math.round(v))) });
                }}
              />
              ms
            </label>
          <label className="check-line small" style={{ marginTop: 8 }}>
            <input type="checkbox" checked={settings.animatePlacing} onChange={(e) => setSettings({ animatePlacing: e.target.checked })} />
            <span>Dropped items slide into place</span>
          </label>
          <label className="row small" style={{ marginTop: 4 }}>
              <span className="muted">Slide time</span>
              <NumInput
                min={0}
                max={2000}
                step={25}
                aria-label="Slide time (ms)"
                disabled={!settings.animatePlacing}
                value={settings.placeMs}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (e.target.value !== '' && Number.isFinite(v)) setSettings({ placeMs: Math.max(0, Math.min(2000, Math.round(v))) });
                }}
              />
              ms
            </label>
          <label className="row small linger-slider" style={{ marginTop: 8 }} title="How long an item's details stay in the Item box after the pointer leaves it">
              <span className="muted">Details linger</span>
              <input
                type="range"
                min={0}
                max={1000}
                step={5}
                aria-label="Details linger (ms)"
                value={settings.peekLingerMs}
                onChange={(e) => setSettings({ peekLingerMs: Math.max(0, Math.min(1000, Math.round(Number(e.target.value)))) })}
              />
              <span>{settings.peekLingerMs} ms</span>
            </label>
        </section>
        <section className="settings-card" aria-label="Rarity colour">
          <h3 title="For items with a picture; one without a picture always has its full colour.">Rarity colour behind items</h3>
          {rarity('item', 'Items')}
          {rarity('gear', 'Gear')}
        </section>
        <section className="settings-card" aria-label="Item dots">
          <h3>Item dots (sockets)</h3>
          <div className="seg dot-shapes" role="radiogroup" aria-label="Dot shape">
            {DOT_SHAPES.map((shape) => (
              <button key={shape} role="radio" aria-checked={settings.dotShape === shape} className={settings.dotShape === shape ? 'active' : ''} onClick={() => setSettings({ dotShape: shape })}>
                <span className="dot-sample" data-dots={shape}>
                  <i className="dot empty" />
                </span>
                {DOT_LABEL[shape]}
              </button>
            ))}
          </div>
          <label className="row small linger-slider" style={{ marginTop: 8 }}>
            <span className="muted">Size</span>
            <input type="range" min={DOT_MIN} max={DOT_MAX} step={5} aria-label="Dot size (%)" value={settings.dotSize} onChange={(e) => setSettings({ dotSize: Number(e.target.value) })} />
            <span>{settings.dotSize}%</span>
          </label>
        </section>
        <section className="settings-card" aria-label="Turning items">
          <h3>Turning items</h3>
          <div className="small muted settings-sub">In the bag (space or a click)</div>
          {pivot('placedSquarePivot', 'Square items')}
          {pivot('placedOtherPivot', 'Other items')}
          <div className="small muted settings-sub">While dragging (space)</div>
          {pivot('squarePivot', 'Square items, held')}
          {pivot('otherPivot', 'Other items, held')}
        </section>
        <section className="settings-card" aria-label="Selecting">
          <h3>Selecting items</h3>
          <div className="small muted settings-sub">A Shift+drag box or Shift+click rectangle takes</div>
          <div className="seg" role="radiogroup" aria-label="Box selects">
            {(['touch', 'inside'] as const).map((m) => (
              <button key={m} role="radio" aria-checked={settings.boxSelect === m} className={settings.boxSelect === m ? 'active' : ''} onClick={() => setSettings({ boxSelect: m })}>
                {m === 'touch' ? 'Items with a tile in it' : 'Only items fully in it'}
              </button>
            ))}
          </div>
          <div className="small muted" style={{ marginTop: 6 }}>Hold Ctrl+Shift instead of Shift for the other one.</div>
          <label className="check-line small" style={{ marginTop: 8 }}>
            <input type="checkbox" checked={settings.showSelectedName} onChange={(e) => setSettings({ showSelectedName: e.target.checked })} />
            <span>Show the selected item's name in the Bag box</span>
          </label>
        </section>
        <ShareSettingsCard settings={settings} />
        <KeybindsCard settings={settings} />
      </div>
      <div className="small muted" style={{ marginTop: 8 }}>Changes apply at once and are kept in this browser.</div>
    </Dialog>
  );
}
