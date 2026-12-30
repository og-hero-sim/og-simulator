/** Marks the bag slots a hero's skill enhances (Venom's Poison Coating, Cecilia's Instant Casting): press it, then click the slots. */
import type { Enhancer } from '../../engine/enhanced';

export function SlotsButton({ enhancer, marked, on, onToggle }: { enhancer: Enhancer; marked: number; on: boolean; onToggle: () => void }) {
  return (
    <button
      className={on ? 'primary' : undefined}
      aria-pressed={on}
      onClick={onToggle}
      style={on ? undefined : { borderColor: enhancer.color }}
      title={on ? 'Click a marked slot to take the mark off' : `Mark the ${enhancer.count === 1 ? 'slot' : `${enhancer.count} slots`} ${enhancer.skill} enhances: ${enhancer.label}`}
    >
      {enhancer.skill} {marked}/{enhancer.count}
    </button>
  );
}
