import { useLayoutEffect, useRef } from 'react';

/** Phones: the steps, in a row that slides from step to step: the first one is always whole, and the last one fades out while there are more. */
export function StepBar<T extends string>({ steps, step, onGo }: { steps: readonly { id: T; label: string }[]; step: T; onGo: (id: T) => void }) {
  const ref = useRef<HTMLElement>(null);
  const edge = () => {
    const el = ref.current;
    el?.classList.toggle('more', el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  };
  // The step before the open one at the left edge, or the open one when both don't fit. The row can go on past its last step for it.
  const place = () => {
    const el = ref.current;
    const open = el?.querySelector<HTMLElement>('.active');
    if (!el || !open) return;
    const before = open.previousElementSibling as HTMLElement | null;
    const end = open.offsetLeft + open.offsetWidth;
    const first = before && end - before.offsetLeft <= el.clientWidth ? before : open;
    const start = first.offsetLeft - el.offsetLeft;
    el.style.paddingRight = '0';
    el.style.paddingRight = `${Math.max(0, start + el.clientWidth - el.scrollWidth)}px`;
    el.scrollLeft = start;
    edge();
  };
  useLayoutEffect(place, [step]);
  useLayoutEffect(() => {
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, []);
  return (
    <nav ref={ref} className="steps" aria-label="Steps" onScroll={edge}>
      {steps.map((x, i) => (
        <button key={x.id} aria-current={step === x.id ? 'step' : undefined} className={step === x.id ? 'active' : ''} onClick={() => onGo(x.id)}>
          {i + 1}. {x.label}
        </button>
      ))}
    </nav>
  );
}
