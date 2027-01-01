/** The Build box over the page: which build is open, saving, sharing and starting builds. */
import { buildLoadout } from '../../engine/loadout';
import { applySetup } from '../../engine/layoutSetup';
import type { LayoutData } from '../../engine/model';
import { readBuild } from '../../engine/saves';
import { copyIcon } from '../assets';
import { bagImageBlob } from '../bagImage';
import { FitBagPreview } from '../components/BagPreview';
import { BuildPicker } from '../components/BuildPicker';
import { ViewToggle } from '../components/ItemBrowser';
import { Panel } from '../components/Panel';
import { TestStatsChip } from '../components/TestStats';
import { TEMP_BUILD, lastBuild, tempBuild } from '../saves';
import { type Settings, setSettings } from '../settings';
import type { BuildCodes } from './buildCodes';
import type { ShownBuild } from './shownBuild';
import type { Arrangement } from './useArrangement';
import type { BagActions } from './useBagActions';
import type { BagPicture } from './useBagPicture';
import type { BuildEdit } from './useBuildEdit';
import type { BuildFiles } from './useBuildFiles';
import type { LoadedGame } from './useGameData';
import type { Loadouts } from './useLoadouts';
import type { Messages } from './useMessages';
import type { Navigation } from './useNavigation';
import type { Saves } from './useSaves';

interface Props {
  build: ShownBuild;
  dataRef: LoadedGame['dataRef'];
  saves: Saves;
  loadouts: Loadouts;
  edit: BuildEdit;
  files: BuildFiles;
  codes: BuildCodes;
  picture: BagPicture;
  nav: Navigation;
  arrangement: Arrangement;
  settings: Settings;
  withAllGear: BagActions['withAllGear'];
  setSelected: (id: string | null) => void;
  setPinned: (key: string | null) => void;
  /** Open the screenshot import (with a picture already pasted, or none yet). */
  onScreenshot: (picture: Blob | null) => void;
  say: Messages['say'];
}

export function BuildStrip({ build, dataRef, saves, loadouts, edit, files, codes, picture, nav, arrangement, settings, withAllGear, setSelected, setPinned, onScreenshot, say }: Props) {
  const { data, loadout, bagLayout, editingEnemy, enemyName } = build;
  const { account, v1Ref, builds, buildModes, openLayout, openTemp, layout, setLayout, layoutName, setLayoutName, setLayoutDirty, unsaved } = saves;
  const { enemyBuild, testStats, setTestStats } = loadouts;
  const { editLayout, editBag, layoutAsBuild } = edit;
  const { previewOn, togglePreview, previewTexts, buildContents, loadPreviews, doSaveEnemyBuild, doDeleteLayout, doSaveLayout, doRename } = files;
  const { makeMyCode, doImportCode, makeEnemyCode, doImportEnemyCode } = codes;
  const { copied, copyBagPicture } = picture;
  const { tab, mobile, wideBuild, modeSection } = nav;
  const { arranging, setArranging, startArranging } = arrangement;

  /** A build's bag for the list's previews (null = the temp build); the open build is shown as it is now. */
  const previewOf = (name: string | null) => {
    if (!data || !account) return null;
    try {
      let l: LayoutData;
      if (!editingEnemy && (name ?? '') === layoutName) l = layout;
      else if (name === null) {
        const t = tempBuild.read();
        l = t ? readBuild(t.text, { v1Profile: v1Ref.current, data: dataRef.current }).layout : { placements: [] };
      } else {
        const text = previewTexts[name];
        if (!text) return <span className="small muted">…</span>;
        l = readBuild(text, { v1Profile: v1Ref.current, data: dataRef.current }).layout;
      }
      return <FitBagPreview loadout={buildLoadout(data, applySetup(account, l.setup), l)} />;
    } catch {
      return <span className="small muted">no preview</span>;
    }
  };

  return (
    <Panel
      id="battle.build"
      className="build-box"
      title={editingEnemy ? `${enemyName}'s build` : 'Build'}
    >
      <BuildPicker
        builds={builds}
        active={editingEnemy ? (enemyBuild?.source_layout ?? '') : layoutName}
        dirty={editingEnemy ? false : unsaved}
        saveEnabled={editingEnemy}
        noTemp={editingEnemy}
        // Only the gear a new build starts with isn't work that could be lost.
        tempHasItems={!layoutName && layout.placements.some((x) => !data.gear.has(x.item))}
        what={editingEnemy ? `${enemyName}'s build` : 'your build'}
        previews={previewOn}
        // The list: names only, or each build's bag too; its toggle is in the open list, the only thing it changes (2026-12-31).
        hotkeys={tab === 'bag'}
        label={editingEnemy ? `${enemyName}'s build` : 'Build'}
        listButtons={
          <ViewToggle
            label="Build list view"
            names={['Build names only', 'Build bag pictures']}
            titles={['Build list: names', "Build list: each build's bag too"]}
            view={previewOn ? 'compact' : 'list'}
            onChange={(v) => (v === 'compact') !== previewOn && togglePreview()}
          />
        }
        headButtons={<>
          {tab === 'bag' && wideBuild && !mobile && (
            <span className="view-toggle arrange-toggle">
            <button className={arranging ? 'active' : ''} aria-pressed={arranging} aria-label="Arrange the boxes" title="Arrange the boxes: move and resize them" onClick={() => (arranging ? setArranging(false) : startArranging())}>
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M2 2.5h5v11H2zM9.5 2.5H14v4H9.5zM9.5 9H14v4.5H9.5z" />
              </svg>
            </button>
            </span>
          )}
        </>}
        shareButtons={
          tab === 'bag' && (
            <span className="copy-wrap">
              <button
                className="bar-icon"
                aria-label="Bag → screenshot"
                disabled={bagLayout.placements.length === 0}
                title="Bag → screenshot: copy a picture of this bag to the clipboard (Export also saves it as a file)"
                onClick={() => void copyBagPicture()}
              >
                <img className="bag-tool-pic" src={copyIcon()} alt="" />
              </button>
              {copied !== null && (
                <span key={copied} className="copied-note" role="status">
                  Copied!
                </span>
              )}
            </span>
          )
        }
        extraButtons={
          <>
            {!editingEnemy && <TestStatsChip tests={testStats} onRevert={() => setTestStats({})} />}
            {settings.maxEverything && !editingEnemy && (
              // Max everything is on: in the build bar, no extra height (user, 2026-12-13).
              <span className="max-all-chip" role="alert" title="Builds act as if you own every hero, pet and skin at max stars, so this build may use things you don't own (e.g. a 3★ starting item with a 2★ hero) and may not work in game.">
                <b>⚠ Max Everything is on</b>
                <span className="max-all-why">may use things you don't own</span>
                <button className="small" onClick={() => setSettings({ maxEverything: false })}>
                  Turn off
                </button>
              </span>
            )}
          </>
        }
        renderPreview={previewOf}
        contents={buildContents}
        onOpenList={() => void loadPreviews()}
        modes={buildModes}
        mode={modeSection}
        onSave={(n, mode) => (editingEnemy ? doSaveEnemyBuild(n, mode) : doSaveLayout(n, mode))}
        onRename={(from, to, mode) => void doRename(from, to, mode)}
        onDelete={(n) => void doDeleteLayout(n)}
        onOpenTemp={openTemp}
        onLoad={(n) => {
          if (!editingEnemy) return void openLayout(n);
          layoutAsBuild(n)
            .then((b) => {
              editLayout((l) => {
                const en = l.battle?.enemy;
                return en && typeof en === 'object' ? { ...l, battle: { ...l.battle!, enemy: { ...en, name: n, build: b } } } : l;
              });
              say(`Loaded "${n}" as ${enemyName}'s build.`);
            })
            .catch((e) => say(`Couldn't load "${n}": ${(e as Error).message}`, true));
        }}
        makeCode={editingEnemy ? makeEnemyCode : makeMyCode}
        {...(loadout ? { bagImage: () => bagImageBlob(loadout) } : {})}
        allowAccount={!editingEnemy}
        onImportCode={(code, useAccount) => (editingEnemy ? doImportEnemyCode(code) : doImportCode(code, useAccount))}
        onScreenshot={onScreenshot}
        onCopy={
          editingEnemy
            ? undefined
            : () => {
                // A copy of this build as it is now (unsaved changes included) in the temp build; the saved build stays as saved.
                setLayout(({ name: _name, ...rest }) => rest);
                setLayoutName('');
                setLayoutDirty(false);
                lastBuild.set(TEMP_BUILD);
                say(`Copied "${layoutName}" into the temp build. Save it under a new name to keep it.`);
              }
        }
        onNew={() => {
          if (editingEnemy) {
            editBag(() => withAllGear({ placements: [] }));
            setSelected(null);
            return;
          }
          // A new build starts in the temp build, with this build's hero, blessings, gear, pets and skins, and only the gear in the bag.
          setLayout((l) => withAllGear({ placements: [], ...(l.hero ? { hero: l.hero } : {}), ...(l.setup ? { setup: l.setup } : {}), ...(l.battle ? { battle: l.battle } : {}) }));
          setLayoutName('');
          setLayoutDirty(false);
          lastBuild.set(TEMP_BUILD);
          setSelected(null);
          setPinned(null);
        }}
      />
    </Panel>
  );
}
