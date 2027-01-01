/** The phone view's top bar (menu and steps) and its Back / Next buttons. */
import { StepBar } from '../components/StepBar';
import { STEPS } from './steps';
import type { Navigation } from './useNavigation';

/** Phones: one bar with ☰ (the sidebar opens over the page) and the steps. */
export function PhoneBar({ nav: { tab, step, goStep, menuOpen, setMenuOpen } }: { nav: Navigation }) {
  return (
    <div className="phone-bar">
      <button className="menu-button" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
        ☰
      </button>
      {STEPS.some((x) => x.tab === tab) ? (
        <StepBar steps={STEPS} step={step} onGo={goStep} />
      ) : (
        <h1>OG Backpack Simulator</h1>
      )}
    </div>
  );
}

export function StepNav({ nav: { step, goStep } }: { nav: Navigation }) {
  const i = STEPS.findIndex((x) => x.id === step);
  return (
    <div className="step-nav">
      <button disabled={i <= 0} onClick={() => goStep(STEPS[i - 1]!.id)}>
        ← Back
      </button>
      <span className="small muted">
        {i + 1} / {STEPS.length}
      </span>
      <button className="primary" disabled={i >= STEPS.length - 1} onClick={() => goStep(STEPS[i + 1]!.id)}>
        {i < STEPS.length - 1 ? `Next: ${STEPS[i + 1]!.label} →` : 'Done'}
      </button>
    </div>
  );
}
