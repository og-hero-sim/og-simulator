import { useLayoutEffect, useRef } from 'react';

/** Phones: the steps, in a row that slides. A side with more steps fades out, so a name never looks cut off there. */
export function StepBar<T extends string>({ steps, step, onGo }: { steps: readonly { id: T; label: string }[]; step: T; onGo: (id: T) => void }) {
  const ref = useRef<HTMLElement>(null);
  const edges = () => {
    const el = ref.current;
    if (!el) return;
    el.classList.toggle('more-left', el.scrollLeft > 1);
    el.classList.toggle('more-right', el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  };
  useLayoutEffect(() => {
    const el = ref.current;
    const open = el?.querySelector<HTMLElement>('.active');
    // The open step in the middle, with the ones before and after it beside it.
    if (el && open) el.scrollLeft = open.offsetLeft - el.offsetLeft - (el.clientWidth - open.offsetWidth) / 2;
    edges();
  }, [step]);
  useLayoutEffect(() => {
    window.addEventListener('resize', edges);
    return () => window.removeEventListener('resize', edges);
  }, []);
  return (
    <nav ref={ref} className="steps" aria-label="Steps" onScroll={edges}>
      {steps.map((x, i) => (
        <button key={x.id} aria-current={step === x.id ? 'step' : undefined} className={step === x.id ? 'active' : ''} onClick={() => onGo(x.id)}>
          {i + 1}. {x.label}
        </button>
      ))}
    </nav>
  );
}
