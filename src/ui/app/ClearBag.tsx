/** Clear all: asking before the bag (and the storage) is emptied. */
import { useRef, useState } from 'react';
import { Dialog } from '../components/Dialog';
import type { ShownBuild } from './shownBuild';
import type { BuildEdit } from './useBuildEdit';

export function useClearBag() {
  /** Clear all: asking first, right at the button (tester, 2026-12-14). */
  const clearButton = useRef<HTMLButtonElement>(null);
  const [askClear, setAskClear] = useState(false);
  const [clearStorage, setClearStorage] = useState(false);
  return { clearButton, askClear, setAskClear, clearStorage, setClearStorage };
}
export type ClearBag = ReturnType<typeof useClearBag>;

interface Props {
  clear: ClearBag;
  build: ShownBuild;
  editBag: BuildEdit['editBag'];
  setSelected: (id: string | null) => void;
  setPinned: (key: string | null) => void;
}

export function ClearBagDialog({ clear: { clearButton, setAskClear, clearStorage, setClearStorage }, build: { bagLayout, storedOwn }, editBag, setSelected, setPinned }: Props) {
  return (
    <Dialog
      title="Clear the bag?"
      anchor={clearButton.current}
      onCancel={() => setAskClear(false)}
      actions={[
        {
          label: 'Clear all',
          kind: 'danger',
          disabled: !bagLayout.placements.length && !clearStorage,
          onClick: () => {
            setAskClear(false);
            editBag((l) => ({ ...l, placements: [], ...(clearStorage ? { storage: undefined } : {}) }));
            setSelected(null);
            setPinned(null);
          },
        },
      ]}
    >
      <p className="small">
        Takes {bagLayout.placements.length} item{bagLayout.placements.length === 1 ? '' : 's'} out of the bag. Ctrl+Z undoes it.
      </p>
      {storedOwn > 0 && (
        <label className="check-line small">
          <input type="checkbox" checked={clearStorage} onChange={(e) => setClearStorage(e.target.checked)} />
          <span>Clear the storage too ({storedOwn})</span>
        </label>
      )}
    </Dialog>
  );
}
