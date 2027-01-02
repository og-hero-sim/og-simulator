/** Around a puzzle's boxes: nothing of its own, until the player arranged them (Discord suggestion, 2027-01-02). */
import type { ReactNode } from 'react';
import type { PuzzleBoxes } from '../app/useArrangement';
import { ArrangeLayer } from './ArrangeLayer';

export function PuzzleFrame({ boxes: { page, arranged, pageRoom, arranging, setArranging, folded, save }, children }: { boxes: PuzzleBoxes; children: ReactNode }) {
  return (
    <div ref={page} className={`puzzle-frame${arranged ? ' arranged' : ''}`}>
      {children}
      {arranged && pageRoom && (
        <ArrangeLayer
          tree={arranged}
          width={pageRoom.w}
          height={pageRoom.h}
          folded={folded}
          arranging={arranging}
          optional={[]}
          onChange={save}
          onReset={() => {
            save(null);
            setArranging(false);
          }}
          onDone={() => setArranging(false)}
        />
      )}
    </div>
  );
}
