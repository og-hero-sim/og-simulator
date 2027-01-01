/** The Item editor page: game data, or items only monsters use. */
import { useState } from 'react';
import type { GameData } from '../../engine/loader';
import { EnemyItemEditor } from '../components/EnemyItemEditor';
import { type EditTarget, ItemEditor } from '../components/ItemEditor';
import type { SaveStore } from '../saves';
import type { LoadedGame } from './useGameData';
import type { Messages } from './useMessages';

/** What the page has open, kept while other pages are. */
export function useItemEditor() {
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  /** Item editor tab: the game's data, or monster items for enemies. */
  const [editorMode, setEditorMode] = useState<'game' | 'enemy'>('game');
  return { editTarget, setEditTarget, editorMode, setEditorMode };
}

interface Props {
  data: GameData;
  store: SaveStore;
  editor: ReturnType<typeof useItemEditor>;
  refresh: LoadedGame['refresh'];
  say: Messages['say'];
}

export function ItemEditorPage({ data, store, editor: { editTarget, setEditTarget, editorMode, setEditorMode }, refresh, say }: Props) {
  return (
    <>
      <div className="row editor-head" data-tour="editor.head">
        <div className="tabs" role="tablist" aria-label="Item editor mode">
          <button role="tab" aria-selected={editorMode === 'game'} className={editorMode === 'game' ? 'active' : ''} onClick={() => setEditorMode('game')}>
            Game items, gear and pets
          </button>
          <button role="tab" aria-selected={editorMode === 'enemy'} className={editorMode === 'enemy' ? 'active' : ''} onClick={() => setEditorMode('enemy')}>
            Monster items
          </button>
        </div>
        <span className="small muted">
          {editorMode === 'game'
            ? `Fix or add game data: shapes and item dots, stats, effects. ${store.kind === 'files' ? 'Your changes are saved into the database (data/<kind>.yaml); where they differ from the wiki, the wiki value is kept under corrections' : 'Your changes override the game data field by field and are kept in this browser (they go into your account export)'}.`
            : 'Items only enemies use (a monster\'s attacks and abilities), to give a typed-in enemy a bag.'}
        </span>
      </div>
      {editorMode === 'game' ? (
        <ItemEditor
          data={data}
          target={editTarget}
          onTarget={setEditTarget}
          onSaved={async (msg) => {
            say(msg);
            await refresh();
          }}
          onError={(msg) => say(msg, true)}
        />
      ) : (
        <EnemyItemEditor
          data={data}
          onSaved={async (msg) => {
            say(msg);
            await refresh();
          }}
          onError={(msg) => say(msg, true)}
        />
      )}
    </>
  );
}
