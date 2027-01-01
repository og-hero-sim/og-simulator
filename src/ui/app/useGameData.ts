/** The game's data files, read from where the app keeps them and checked. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type GameData, loadGameData } from '../../engine/loader';
import type { Snapshot } from '../api';
import type { SaveStore } from '../saves';
import { enginePool } from '../workers/pool';

export function useGameData(store: SaveStore) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loaded = useMemo(() => (snap ? loadGameData(snap.data) : null), [snap]);
  // The worker pool (Monte Carlo, optimizer, screenshot import) gets the same data files, item editor edits included.
  useEffect(() => {
    if (snap) enginePool().setData(snap.data);
  }, [snap]);
  const data: GameData | null = loaded?.data ?? null;
  const dataRef = useRef<GameData | null>(null);
  dataRef.current = data;

  const refresh = useCallback(async () => {
    try {
      setSnap({ data: await store.readData(), profile: null, layouts: [] });
      setLoadError(null);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, [store]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return { snap, loadError, loaded, data, dataRef, refresh };
}
export type LoadedGame = ReturnType<typeof useGameData>;
