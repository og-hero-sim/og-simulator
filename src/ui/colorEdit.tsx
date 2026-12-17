/**
 * Advanced colours (user, 2026-12-13): with it on (Settings › Look), the site works as usual, and Ctrl+click on
 * any part of it picks that part to recolour: its text, background or border, for just that one or for every part
 * like it (all buttons of that kind …). Each change is a rule kept in the settings; Undo takes the last one off
 * and Reset all takes every one off.
 */
import { useEffect, useState } from 'react';
import { type ColorRule, getSettings, setSettings, useSettings } from './settings';

export type { ColorRule };

/** Classes that only say what state a part is in (they come and go), so they don't make parts "different". */
const STATE = /^(active|open|on|selected|hovered|touched|invalid|flash|dim|pending-select|over|disabled|listening|clash|none|empty|has-sprite|edit-mask|enhanced)$/;
const esc = (s: string) => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(s) : s.replace(/[^\w-]/g, (c) => `\\${c}`));

/** "All like it": the tag and its lasting classes (button.primary, .panel-head h2 …). */
export function similarSelector(el: Element): string {
  const cls = [...el.classList].filter((c) => !STATE.test(c));
  const own = `${el.tagName.toLowerCase()}${cls.map((c) => `.${esc(c)}`).join('')}`;
  if (cls.length) return own;
  // No classes of its own: say what it's inside, so it isn't every <span> on the page.
  const parent = el.parentElement;
  const pc = parent ? [...parent.classList].filter((c) => !STATE.test(c)) : [];
  return pc.length ? `${parent!.tagName.toLowerCase()}${pc.map((c) => `.${esc(c)}`).join('')} > ${own}` : own;
}

/** "Just this one": a path from the nearest part with a lasting name (an id, a tour mark or a label). */
export function exactSelector(el: Element): string {
  const parts: string[] = [];
  let cur: Element | null = el;
  while (cur && cur !== document.body) {
    if (cur.id) {
      parts.unshift(`#${esc(cur.id)}`);
      break;
    }
    const tour = cur.getAttribute('data-tour');
    if (tour) {
      parts.unshift(`[data-tour="${tour}"]`);
      break;
    }
    const parent: Element | null = cur.parentElement;
    const i = parent ? [...parent.children].indexOf(cur) + 1 : 1;
    const label = cur.getAttribute('aria-label');
    parts.unshift(label && !label.includes('"') ? `${cur.tagName.toLowerCase()}[aria-label="${label}"]` : `${similarSelector(cur).split(' > ').pop()}:nth-child(${i})`);
    cur = parent;
  }
  return parts.join(' > ');
}

/** The stylesheet for the rules (later rules win). */
export function colorCss(rules: readonly ColorRule[]): string {
  return rules.map((r) => `${r.sel} { ${r.prop}: ${r.value} !important; }`).join('\n');
}

/** Puts the rules on the page. */
export function applyColorRules(rules: readonly ColorRule[]) {
  const doc = globalThis.document;
  if (!doc) return;
  let tag = doc.getElementById('og-custom-colors') as HTMLStyleElement | null;
  if (!rules.length) {
    tag?.remove();
    return;
  }
  if (!tag) {
    tag = doc.createElement('style');
    tag.id = 'og-custom-colors';
    doc.head.appendChild(tag);
  }
  tag.textContent = colorCss(rules);
}

const toHex = (c: string): string => {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(c);
  if (!m || m[4] === '0') return '#000000';
  return `#${[m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`;
};
const PROPS: { prop: ColorRule['prop']; label: string; css: string }[] = [
  { prop: 'color', label: 'Text', css: 'color' },
  { prop: 'background-color', label: 'Background', css: 'backgroundColor' },
  { prop: 'border-color', label: 'Border', css: 'borderTopColor' },
];

/** The colour mode's bar and its picker. Mounted always; does nothing while the mode is off. */
export function ColorEditor() {
  const { colorEdit, colorRules } = useSettings();
  const [pick, setPick] = useState<{ el: Element; x: number; y: number } | null>(null);
  const [scope, setScope] = useState<'this' | 'similar'>('similar');
  const [prop, setProp] = useState<ColorRule['prop']>('background-color');
  const [value, setValue] = useState('#000000');

  useEffect(() => applyColorRules(colorRules), [colorRules]);
  useEffect(() => {
    if (!colorEdit) {
      setPick(null);
      return;
    }
    const onClick = (e: MouseEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const el = e.target as Element | null;
      if (!el || el.closest('.color-edit-ui')) return;
      e.preventDefault();
      e.stopPropagation();
      setPick({ el, x: e.clientX, y: e.clientY });
      const st = getComputedStyle(el);
      setValue(toHex(st[PROPS.find((p) => p.prop === prop)!.css as 'color']));
    };
    // Before the site's own handlers: while this is on, Ctrl+click (in the bag too) only picks a part.
    const block = (e: Event) => {
      const m = e as MouseEvent;
      if ((m.ctrlKey || m.metaKey) && !(m.target as Element | null)?.closest?.('.color-edit-ui')) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('pointerdown', block, true);
    window.addEventListener('mousedown', block, true);
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('pointerdown', block, true);
      window.removeEventListener('mousedown', block, true);
      window.removeEventListener('click', onClick, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colorEdit]);

  if (!colorEdit) return null;
  const sel = pick ? (scope === 'this' ? exactSelector(pick.el) : similarSelector(pick.el)) : '';
  const count = sel ? document.querySelectorAll(sel).length : 0;
  const apply = () => {
    if (!sel) return;
    setSettings({ colorRules: [...getSettings().colorRules, { sel, prop, value }] });
  };
  const choose = (p: ColorRule['prop']) => {
    setProp(p);
    if (pick) setValue(toHex(getComputedStyle(pick.el)[PROPS.find((x) => x.prop === p)!.css as 'color']));
  };
  return (
    <>
      <div className="color-edit-ui color-edit-bar" role="toolbar" aria-label="Colour mode">
        <b>🎨 Colour mode</b>
        <span className="small muted">Ctrl+click any part to recolour it</span>
        <button className="small" disabled={!colorRules.length} onClick={() => setSettings({ colorRules: getSettings().colorRules.slice(0, -1) })}>
          Undo
        </button>
        <button className="small" disabled={!colorRules.length} onClick={() => setSettings({ colorRules: [] })}>
          Reset all
        </button>
        <button className="small primary" onClick={() => setSettings({ colorEdit: false })}>
          Done
        </button>
      </div>
      {pick && (
        <div
          className="color-edit-ui color-edit-pop"
          role="dialog"
          aria-label="Recolour"
          style={{ left: Math.min(pick.x + 8, window.innerWidth - 300), top: Math.min(pick.y + 8, window.innerHeight - 220) }}
        >
          <div className="seg" role="radiogroup" aria-label="Which parts">
            <button role="radio" aria-checked={scope === 'this'} className={scope === 'this' ? 'active' : ''} onClick={() => setScope('this')}>
              Just this one
            </button>
            <button role="radio" aria-checked={scope === 'similar'} className={scope === 'similar' ? 'active' : ''} onClick={() => setScope('similar')}>
              All like it
            </button>
          </div>
          <div className="small muted">{count} part{count === 1 ? '' : 's'} on this page</div>
          <div className="seg" role="radiogroup" aria-label="What to colour">
            {PROPS.map((p) => (
              <button key={p.prop} role="radio" aria-checked={prop === p.prop} className={prop === p.prop ? 'active' : ''} onClick={() => choose(p.prop)}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="row">
            <input type="color" aria-label="New colour" value={value} onChange={(e) => setValue(e.target.value)} />
            <input aria-label="New colour (hex)" defaultValue={value} key={value} size={8} onChange={(e) => /^#[0-9a-f]{6}$/i.test(e.target.value.trim()) && setValue(e.target.value.trim())} />
            <button className="small primary" onClick={apply}>
              Apply
            </button>
            <button className="small" onClick={() => setPick(null)}>
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}
