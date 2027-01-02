/** Overgeared Hero backpack simulator — local web UI (SPEC §8). */
import { useMemo, useState } from 'react';
import type { Profile } from '../engine/model';
import { parseAbbrev } from '../engine/numbers';
import { BackupDialog, ExportDialog, ImportDialog } from './app/AccountDialogs';
import { BagBox } from './app/BagBox';
import { buildCodes } from './app/buildCodes';
import { BuildPage } from './app/BuildPage';
import { BuildStrip } from './app/BuildStrip';
import { buildChecks } from './app/checks';
import { ClearBagDialog, useClearBag } from './app/ClearBag';
import { ItemBox, itemBoxContents } from './app/ItemBox';
import { ItemEditorPage, useItemEditor } from './app/ItemEditorPage';
import { ItemsPanel } from './app/ItemsPanel';
import { LoadNotes, MessageToast } from './app/MessageBoxes';
import { PhoneBar, StepNav } from './app/PhoneSteps';
import { ScreenshotWindow } from './app/ScreenshotWindow';
import { SettingsDialog } from './app/SettingsDialog';
import { SettingsTour } from './app/SettingsTour';
import { SetupBoxes } from './app/SetupBoxes';
import { shownBuild } from './app/shownBuild';
import { STEPS } from './app/steps';
import { TutorialWindows } from './app/TutorialWindows';
import { useAccountFiles } from './app/useAccountFiles';
import { useArrangement } from './app/useArrangement';
import { useBagActions } from './app/useBagActions';
import { useBagCellSize } from './app/useBagCellSize';
import { useBagPicture } from './app/useBagPicture';
import { useBuildEdit } from './app/useBuildEdit';
import { useBuildFiles } from './app/useBuildFiles';
import { useGameData } from './app/useGameData';
import { useItemBox } from './app/useItemBox';
import { useItemDetails } from './app/useItemDetails';
import { useLoadouts } from './app/useLoadouts';
import { useMessages } from './app/useMessages';
import { useNavigation } from './app/useNavigation';
import { accountOf, useSaves } from './app/useSaves';
import { useScreenshotImport } from './app/useScreenshotImport';
import { useSelection } from './app/useSelection';
import { useShortcuts } from './app/useShortcuts';
import { useTutorial } from './app/useTutorial';
import { assetUrl } from './assets';
import { ColorEditor } from './colorEdit';
import { BattleTab } from './components/BattleTab';
import { DataPanel } from './components/DataPanel';
import { Dialog } from './components/Dialog';
import { LandingPage } from './components/Landing';
import { MonsterMaker } from './components/MonsterMaker';
import { OptimizePanel } from './components/OptimizePanel';
import { ProfileEditor } from './components/ProfileEditor';
import { PuzzlePage } from './components/PuzzlePage';
import { type NavSection, type Page, Sidebar, SideRail, type SideTools } from './components/Sidebar';
import { SiteFooter } from './components/SiteFooter';
import { useBoxView } from './components/SlotTiles';
import { DragLayer } from './drag';
import { type SaveStore, StoreContext, fileStore } from './saves';
import { getSettings, setSettings, useSettings } from './settings';
import { buildDataRefs } from './state/dataFlags';

/**
 * The whole app: what it keeps (one hook per subject, in src/ui/app), what follows from it, and the pages. The hooks
 * stay here, above the pages, so nothing is lost when a page closes.
 */
export function App({ store: givenStore }: { store?: SaveStore } = {}) {
  const store = useMemo(() => givenStore ?? fileStore(), [givenStore]);
  const settings = useSettings();
  const nav = useNavigation(settings);
  const { tab, setTab, section, setSection, modeSection, menuOpen, setMenuOpen, mobile, small, wideBuild, step, goStep, openProfile } = nav;
  const messages = useMessages();
  const { say } = messages;
  const selection = useSelection();
  const { setSelected } = selection;
  const clear = useClearBag();
  /** The Fight button was pressed: the Battle tab runs as soon as it can (0 = nothing asked). */
  const [runRequest, setRunRequest] = useState(0);
  const editor = useItemEditor();
  const tutorial = useTutorial();
  const { showGuide, setShowGuide, closeLanding, askTour, setAskTour, askBackup, setAskBackup } = tutorial;
  // Compact view of the Gear, Pets and Skins boxes (tester's idea, user 2026-12-13).
  const [gearView, , gearToggle] = useBoxView('gear');
  const [showSettings, setShowSettings] = useState(false);
  const [settingsTour, setSettingsTour] = useState(false);
  /** Opening a build from the Battle tab while the open one has unsaved changes: asks first. */
  const [askOpen, setAskOpen] = useState<{ name: string | null } | null>(null);
  const arrangement = useArrangement({ settings, shown: wideBuild && !mobile && tab === 'bag', gearView });
  const detailsDocked = !!arrangement.places?.details;
  const itemBox = useItemBox({ mobile, docked: detailsDocked, setSelected });
  const { setPinned } = itemBox;
  const game = useGameData(store);
  const { snap, loadError, loaded, data, dataRef, refresh } = game;
  const saves = useSaves({ store, game, messages, setSelected, setPinned });
  const { account, setAccount, builds, openLayout, openTemp, layout, layoutName, unsaved } = saves;
  const loadouts = useLoadouts({ data, saves, settings, modeSection });
  const { setSide, testStats, setTestStats, realProfile, profile, enemyName, editingEnemy, bagProfile, modeLayout, ownLoadout, playerLoadout, loadout, issues, stats, profileIssues } = loadouts;
  const detailsOf = useItemDetails(data, loadouts);
  const edit = useBuildEdit({ data, saves, loadouts, messages, setSelected, setPinned });
  const { editLayout, editBag, editMyProfile, setBagProfile, myBuild, layoutAsBuild } = edit;
  const screenshot = useScreenshotImport({ tab, layoutName, editingEnemy });
  const actions = useBagActions({ data, loadouts, editBag, selection, itemBox, say, mobile });
  const picture = useBagPicture({ loadout, layoutName, say });
  const files = useBuildFiles({ store, data, saves, loadouts, setEnemyBuild: edit.setEnemyBuild, say });
  const codes = buildCodes({ dataRef, saves, loadouts, edit, messages, setSelected, setPinned });
  const accountFiles = useAccountFiles({ store, game, saves, messages });
  useShortcuts({
    tab,
    selected: selection.selected,
    setSelected,
    setPinned,
    undo: edit.undo,
    duplicateSelected: actions.duplicateSelected,
    onKey: actions.onKey,
    actions: {
      'app.settings': () => setShowSettings(true),
      'app.sidebar': () => (mobile || small ? setMenuOpen((v) => !v) : setSettings({ sidebarHidden: !getSettings().sidebarHidden })),
      ...(tab === 'bag'
        ? {
            'build.preview': () => files.togglePreview(),
            'shot.import': () => screenshot.setShotImport({ blob: null }),
            'shot.copy': () => void picture.copyBagPicture(),
            'shot.download': () => void picture.downloadBagPicture(),
          }
        : {}),
    },
  });
  const cellNow = useBagCellSize({ loadout, bagBoxRef: actions.bagBoxRef, settings, nav });
  /** The Fight button: to the Battle tab, running the battle as set there (or asking for an opponent first). */
  const fightNow = () => {
    setRunRequest((n) => n + 1);
    if (mobile) goStep('fight');
    else setTab('battle');
  };
  /** The Battle tab's Edit buttons: that side's build on the Build page (tester, 2027-01-01). */
  const editOnBuildPage = (who: 'me' | 'enemy') => {
    setSide(who);
    setSelected(null);
    // Phones show one step at a time: just switching the tab left an empty page.
    if (mobile) goStep('items');
    else setTab('bag');
  };

  // ---------------------------------------------------------------- render
  if (loadError) {
    return (
      <div className="panel" style={{ margin: 24 }}>
        <h2>Couldn't load the game data</h2>
        <p>{loadError}</p>
        <p className="muted">{store.kind === 'files' ? 'Start the app with `npm run dev` from the project folder.' : 'Reload the page; if it keeps happening, the site may be updating.'}</p>
      </div>
    );
  }
  if (!snap || !loaded || !data || !profile || !bagProfile || !loadout || !playerLoadout || !stats) return <div style={{ padding: 24 }}>Loading game data…</div>;

  /** Edit the profile being shown (mine or the enemy's) with a mutating function. */
  const updateBag = (fn: (p: Profile) => void) => {
    const next = structuredClone(bagProfile);
    fn(next);
    setBagProfile(next);
  };
  // On a phone, a page opens its first step (or stays on the current one if it's on that page): see `step`.
  const goPage = (sec: NavSection, t: Page) => {
    setSection(sec);
    if (t === 'data') nav.setDataFocus(false);
    setTab(t);
    setMenuOpen(false);
  };
  const build = shownBuild({ data, loadout, bagProfile, stats, layout, loadouts });
  const checks = buildChecks({ build, loadouts, placeDef: actions.placeDef, editBag, updateBag, selection, setQuiet: itemBox.setQuiet, goStep, say });

  const buildStrip = (
    <BuildStrip
      build={build}
      dataRef={dataRef}
      saves={saves}
      loadouts={loadouts}
      edit={edit}
      files={files}
      codes={codes}
      picture={picture}
      nav={nav}
      arrangement={arrangement}
      settings={settings}
      withAllGear={actions.withAllGear}
      setSelected={setSelected}
      setPinned={setPinned}
      onScreenshot={(picture) => screenshot.setShotImport({ blob: picture })}
      say={say}
    />
  );
  const details = itemBoxContents(selection, itemBox, detailsOf);
  // Wide screens: no box while nothing is shown; it floats over the shop (Items box), its only spot (user, 2026-12-13).
  const noItemBox = wideBuild && !detailsDocked && !details.length;

  const rail = !mobile && (small || settings.sidebarHidden);
  // Phones: a tool picked from the menu closes it, so it isn't left lying over the page.
  const fromMenu = (run: () => void) => () => {
    setMenuOpen(false);
    run();
  };
  const sideTools: SideTools = {
    onTutorial: showGuide ? undefined : fromMenu(() => setAskTour(true)),
    onExport: fromMenu(() => accountFiles.setAskExport(true)),
    exportTitle: `Download your account and every saved build as one .zip (a backup you can import later). Saved now in ${store.where()}.`,
    onImport: (f) => {
      setMenuOpen(false);
      void accountFiles.doPickAccountFile(f);
    },
    onSettings: fromMenu(() => setShowSettings(true)),
  };
  const heroPics = [...data.heroes.values()].filter((h) => h.icon).map((h) => ({ name: h.name, icon: assetUrl(h.icon) }));
  return (
    <StoreContext.Provider value={store}>
    <DragLayer />
    {showGuide && tab === 'bag' && !askTour && (
      <LandingPage
        heroes={heroPics}
        empty={(account?.heroes.length ?? 0) === 0}
        onProfile={() => {
          closeLanding();
          openProfile();
        }}
        onTour={() => setAskTour(true)}
        onSettings={() => setSettingsTour(true)}
        onClose={closeLanding}
      />
    )}
    <div className={`app${settings.animateRotation ? ' anim-rot' : ''}${tab === 'bag' && !mobile ? ' locked' : ''}`} style={{ ['--rot-ms' as string]: `${settings.rotationMs}ms` }}>
      {showSettings && <SettingsDialog settings={settings} onTour={() => (setShowSettings(false), setSettingsTour(true))} onClose={() => setShowSettings(false)} />}
      {settingsTour && <SettingsTour settings={settings} heroes={heroPics.map((h) => h.icon)} phone={mobile} onClose={() => setSettingsTour(false)} />}
      <ColorEditor />
      {mobile && <PhoneBar nav={nav} />}
      <MessageToast messages={messages} place={settings.messagePlace} />
      <div className={`shell${mobile ? ' mobile' : ''}${menuOpen ? ' menu-open' : ''}${small ? ' small' : ''}${rail ? ' no-sidebar' : ''}`}>
      {rail && (small || !nav.sidebarShown) && <SideRail section={section} mode={modeSection} page={tab} onGo={goPage} tools={sideTools} onShow={() => (small ? setMenuOpen(true) : setSettings({ sidebarHidden: false }))} />}
      {nav.sidebarShown && (
        <Sidebar
          section={section}
          mode={modeSection}
          page={tab}
          dataErrors={loaded.errors.length}
          tools={sideTools}
          leaving={nav.sidebarLeaving}
          onAbout={() => {
            setMenuOpen(false);
            goStep('items');
            setShowGuide(true);
          }}
          onHide={() => (mobile || small ? setMenuOpen(false) : setSettings({ sidebarHidden: true }))}
          onGo={goPage}
        />
      )}
      <div className="content">
      <TutorialWindows tutorial={tutorial} nav={nav} accountText={saves.accountText} setSide={setSide} />
      {accountFiles.askExport && <ExportDialog files={accountFiles} />}
      {askBackup && <BackupDialog store={store} setAskBackup={setAskBackup} doExportAccount={accountFiles.doExportAccount} />}
      <LoadNotes messages={messages} />
      <ImportDialog files={accountFiles} store={store} builds={builds} />
      <ScreenshotWindow screenshot={screenshot} build={build} editBag={editBag} updateBag={updateBag} setSelected={setSelected} setPinned={setPinned} setMessage={messages.setMessage} />
      {clear.askClear && <ClearBagDialog clear={clear} build={build} editBag={editBag} setSelected={setSelected} setPinned={setPinned} />}

      {tab === 'bag' && (
        <BuildPage
          nav={nav}
          settings={settings}
          arrangement={arrangement}
          detailsDocked={detailsDocked}
          loadouts={loadouts}
          gearView={gearView}
          float={itemBox}
          strip={buildStrip}
          items={
            <ItemsPanel
              build={build}
              loadouts={loadouts}
              nav={nav}
              selection={selection}
              itemBox={itemBox}
              startPlacing={actions.startPlacing}
              editBag={editBag}
              onEditItem={(target) => {
                editor.setEditTarget(target);
                setTab('editor');
              }}
            />
          }
          bag={
            <BagBox
              build={build}
              loaded={loaded}
              loadouts={loadouts}
              selection={selection}
              itemBox={itemBox}
              actions={actions}
              editBag={editBag}
              checks={checks}
              clear={clear}
              nav={nav}
              settings={settings}
              cell={cellNow}
              onFight={fightNow}
            />
          }
          itemBox={noItemBox ? null : <ItemBox contents={details} again={settings.keepDetails && detailsDocked ? detailsOf : null} itemBox={itemBox} flashInBag={selection.flashInBag} />}
          setup={
            <SetupBoxes
              build={build}
              layout={layout}
              loadouts={loadouts}
              edit={edit}
              actions={actions}
              updateBag={updateBag}
              arrangement={arrangement}
              nav={nav}
              gearView={gearView}
              gearToggle={gearToggle}
              screenshot={screenshot}
            />
          }
        />
      )}

      {/* Kept mounted (only hidden) so a battle's results survive switching tabs. */}
      <div style={tab === 'battle' ? undefined : { display: 'none' }}>
        <BattleTab
          onProfile={openProfile}
          onMode={mobile ? (m) => goPage(m, 'battle') : undefined}
          visible={tab === 'battle'}
          runRequest={runRequest}
          onRunRequestHandled={() => setRunRequest(0)}
          only={mobile ? (step === 'fight' ? 'fight' : 'opponent') : undefined}
          data={data}
          layout={layout}
          profile={profile}
          layoutName={layoutName}
          builds={builds}
          battle={layout.battle}
          onChange={(b) => editLayout((l) => ({ ...l, battle: b }), false)}
          myBuild={myBuild}
          layoutAsBuild={layoutAsBuild}
          onEditEnemy={() => editOnBuildPage('enemy')}
          onEditMine={() => editOnBuildPage('me')}
          onOpenBuild={(name) => {
            if ((name ?? '') === layoutName) return;
            if (unsaved) setAskOpen({ name });
            else if (name === null) openTemp();
            else void openLayout(name);
          }}
          onKeep={(l) => {
            editLayout((cur) => ({ ...cur, placements: l.placements, ...(l.storage ? { storage: l.storage } : {}) }));
            say(layoutName ? `Kept the new arrangement in "${layoutName}" (not saved yet).` : 'Kept the new arrangement in the temp build.');
          }}
          onImportOpponent={codes.doImportOpponent}
          onStatsChange={(p) => setAccount(accountOf(p))}
          testStats={testStats}
          onRevertStats={() => setTestStats({})}
          onPetActive={(id, on) => {
            const p = structuredClone(profile);
            for (const pet of p.pets) if (pet.id === id) pet.active = on;
            editMyProfile(p);
          }}
          {...(editingEnemy ? {} : { onPartner: (id: string | null) => editLayout((l) => ({ ...l, partner_hero: id ?? undefined })) })}
          {...(editingEnemy ? {} : { onCarriedAtk: (atk: string) => editLayout((l) => ({ ...l, carried_atk: parseAbbrev(atk) > 0 ? atk : undefined, carried_atk_pct: undefined })) })}
          {...(editingEnemy
            ? {}
            : {
                onCarriedCounter: (status: string, amount: string) =>
                  editLayout((l) => {
                    const { [status]: _old, ...rest } = l.carried_counters ?? {};
                    const next = parseAbbrev(amount) > 0 ? { ...rest, [status]: amount } : rest;
                    return { ...l, carried_counters: Object.keys(next).length ? next : undefined };
                  }),
              })}
          section={modeSection}
          onModeSwitch={(b) => editLayout((l) => ({ ...l, battle: b }), false, false)}
        />
      </div>
      {askOpen && (
        <Dialog
          title={askOpen.name === null ? 'Open the temp build?' : `Open "${askOpen.name}"?`}
          onCancel={() => setAskOpen(null)}
          actions={[
            {
              label: 'Open it',
              kind: 'primary',
              onClick: () => {
                if (askOpen.name === null) openTemp();
                else void openLayout(askOpen.name);
                setAskOpen(null);
              },
            },
          ]}
        >
          <p>Your unsaved changes to "{layoutName}" will be lost.</p>
        </Dialog>
      )}

      {/* Kept mounted (only hidden) so a run and its results survive switching tabs. */}
      <div style={tab === 'optimize' ? undefined : { display: 'none' }}>
        <OptimizePanel
          data={data}
          // Never with typed-over stats: it looks for what's best for the real build.
          profile={ownLoadout!.profile}
          layout={modeLayout}
          layoutName={layoutName}
          loadout={ownLoadout!}
          layouts={builds}
          layoutAsBuild={layoutAsBuild}
          setup={tab === 'optimize' ? buildStrip : null}
          section={modeSection}
          onBattlePage={() => setTab('battle')}
          onForceSkin={(id, on) => {
            const p = structuredClone(ownLoadout!.profile);
            const list = (p.skin_quests_forced ?? []).filter((x) => x !== id);
            p.skin_quests_forced = on ? [...list, id] : list;
            editMyProfile(p);
          }}
          onApply={(placements) => {
            editLayout((l) => ({ ...l, placements: placements.map((p, i) => ({ ...p, id: p.id ?? `${p.item}#${i + 1}` })) }));
            setSide('me');
            setTab('bag');
            say('Optimized build put in the Build tab (not saved yet).');
          }}
        />
      </div>

      {tab === 'profile' && (
        <>
          {editingEnemy && (
            <div className="issue warning" style={{ margin: '8px 12px 0' }}>
              Editing <b>{enemyName}</b>'s profile (stats, heroes, blessings, gear, pets, auras). It's saved with your build.{' '}
              <button onClick={() => setSide('me')}>Back to my profile</button>
            </div>
          )}
          <ProfileEditor
            data={data}
            profile={editingEnemy ? bagProfile : (realProfile ?? bagProfile)}
            issues={profileIssues}
            // Only what's about the account (the build's own checks are in the Build tab).
            loadoutIssues={issues.filter((i) => /^(blessing_|link_)/.test(i.code))}
            onGoToIssue={checks.goToIssue}
            fixesForIssue={checks.issueActions}
            editingEnemy={editingEnemy}
            // My HP / ATK / Block are in the Battle tab's "You" box; phones don't show that box, so they stay here.
            showStats={editingEnemy || mobile}
            // My Profile tab is the account only: heroes, stars, links, auras. It never touches the build's setup.
            onChange={(p) => (editingEnemy ? setBagProfile(p) : setAccount(accountOf(p)))}
          />
        </>
      )}

      {tab === 'puzzle' && <PuzzlePage data={data} say={say} link={nav.puzzleLink} />}
      {tab === 'monster' && <MonsterMaker data={data} linkCode={nav.monsterLink} />}

      {tab === 'editor' && <ItemEditorPage data={data} store={store} editor={editor} refresh={refresh} say={say} />}

      {mobile && STEPS.some((x) => x.tab === tab) && <StepNav nav={nav} />}
      {tab === 'data' && <DataPanel key={nav.dataFocus ? 'build' : 'all'} result={loaded} buildRefs={buildDataRefs(playerLoadout)} focusBuild={nav.dataFocus} />}
      <SiteFooter />
      </div>
      </div>
    </div>
    </StoreContext.Provider>
  );
}
