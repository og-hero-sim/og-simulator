/** The Build page's boxes for the hero, gear, pets, skins and skill links. */
import type { PointerEvent, ReactNode } from 'react';
import type { Profile } from '../../engine/model';
import { petCostIcon } from '../assets';
import { Panel } from '../components/Panel';
import { GearEditor } from '../components/GearEditor';
import { HeroEditor, HeroInfo } from '../components/HeroEditor';
import { LinksEditor } from '../components/LinksEditor';
import { PetsEditor, petPoints } from '../components/PetsEditor';
import { SkinsEditor } from '../components/SkinsEditor';
import type { BoxView } from '../components/SlotTiles';
import { beginDrag } from '../drag';
import type { ShownBuild } from './shownBuild';
import type { Arrangement } from './useArrangement';
import type { BagActions } from './useBagActions';
import type { BuildEdit } from './useBuildEdit';
import type { Loadouts } from './useLoadouts';
import type { Navigation } from './useNavigation';
import type { Saves } from './useSaves';
import type { ScreenshotImportState } from './useScreenshotImport';

// Pets, Skins and Skill links are only ever picked (user, 2026-12-13: they never need a list view): slots only.
const petsView = 'compact' as BoxView;
const skinsView = 'compact' as BoxView;
const linksView = 'compact' as BoxView;

interface Props {
  build: ShownBuild;
  layout: Saves['layout'];
  loadouts: Loadouts;
  edit: BuildEdit;
  actions: BagActions;
  updateBag: (fn: (p: Profile) => void) => void;
  arrangement: Arrangement;
  nav: Navigation;
  gearView: BoxView;
  /** The Gear box's switch between list and compact view. */
  gearToggle: ReactNode;
  screenshot: ScreenshotImportState;
}

export function SetupBoxes({ build, layout, loadouts: { dualAllowed, maxAll }, edit, actions: { swapGear, reclassBag }, updateBag, arrangement: { places, placeOf, slimBox }, nav, gearView, gearToggle, screenshot }: Props) {
  const { data, loadout, bagLayout, bagProfile, editingEnemy, noPets, heroId, partnerId } = build;
  const { editLayout, setBagProfile, setBuildHero, swapHeroes } = edit;
  const { mobile, wideBuild, modeSection, showIf, openProfile } = nav;
  const { unsureRarity, setUnsureRarity } = screenshot;
  const pets = petPoints(data, bagProfile, !!partnerId);
  const linksHero = bagProfile.heroes.find((h) => h.id === bagProfile.active_hero);
  const linksAside = `${linksHero?.links.length ?? 0} / ${linksHero ? data.config!.heroes.skill_link_stars.filter((st) => st <= linksHero.stars).length : 0}`;
  const anyList = !mobile && (wideBuild ? false : [gearView, skinsView, linksView, petsView].includes('list'));
  // A gear piece's picture dragged into the bag (tester, 2026-12-14): one that's missing comes in new, one in the
  // storage box moves from there; one already in the bag is moved in the bag itself.
  const dragGear = (e: PointerEvent, gearId: string, copy: number) => {
    const placed = bagLayout.placements.filter((x) => x.item === gearId);
    const kept = (bagLayout.storage ?? []).filter((x) => x.item === gearId);
    if (copy < placed.length) return;
    const st = kept[copy - placed.length];
    beginDrag(e, st ? { kind: 'stored', id: st.id, item: gearId, rotation: st.rotation ?? 0, grab: 0, inCell: { x: 0.5, y: 0.5 }, scope: 'build' } : { kind: 'item', id: gearId, item: gearId, rotation: 0, grab: 0, inCell: { x: 0.5, y: 0.5 }, scope: 'build' });
  };
  const gearBox = () => (
    <div className={`setup-gear${(places?.gear?.w ?? 0) > 560 ? ' wide-box' : ''}`} style={placeOf('gear') ?? showIf(['gear'])}>
            <Panel id="battle.gear" title="Gear" tools={gearToggle}>
              <GearEditor data={data} profile={bagProfile} update={updateBag} loadout={loadout}
                stored={(bagLayout.storage ?? []).map((s) => s.item)} onDragGear={dragGear}
                onSwap={swapGear}
                unsureRarity={unsureRarity}
                onRarityChecked={(id) => setUnsureRarity((s) => new Set([...s].filter((x) => x !== id)))}
                compact={gearView === 'compact'}
              />
            </Panel>
            </div>
  );
  const petsBox = (
    <div className={`setup-pets${petsView === 'compact' && !mobile ? ' compact' : ''}`} style={placeOf('pets') ?? showIf(['pets'])}>
            <Panel id="battle.pets" title="Pets" aside={noPets ? <span className="muted">Not in raids</span> : petsView === 'compact' ? (
                <span className={`pet-points${pets.used > pets.max ? ' over' : ''}`} title={`Active pets cost ${pets.used} / ${pets.max} points`}>
                  <img src={petCostIcon()} alt="Pet points" />
                  {pets.used} / {pets.max}
                </span>
              ) : `${pets.used} / ${pets.max} points`}>
              <PetsEditor data={data} profile={bagProfile} update={updateBag} dual={!!partnerId} compact={petsView === 'compact'} off={noPets} />
            </Panel>
            </div>
  );
  const skinsBox = (
    <div className={`setup-skins${slimBox('skins')}`} style={placeOf('skins') ?? showIf(['skins'])}>
            <Panel id="battle.skins" title="Skins" aside={`${(bagProfile.equipped_skins ?? []).length} / 2`}>
              <SkinsEditor data={data} profile={bagProfile} update={updateBag} partnerId={partnerId} compact={skinsView === 'compact'} />
            </Panel>
            </div>
  );
  const linksBox = (
    <div className={`setup-links${slimBox('links')}`} style={placeOf('links') ?? showIf(['skins'])}>
            <Panel id="battle.links" title="Skill links" aside={linksAside}>
              <LinksEditor data={data} profile={bagProfile} update={updateBag} partnerId={partnerId} compact={linksView === 'compact'} />
            </Panel>
            </div>
  );
  return (
    <>
      {/* Gear, Skins, Skill links and Pets each have a list and a compact view, in any mix (user, 2026-12-13):
          boxes in list view go to the top; compact ones fit below, Gear beside Skins over Skill links, Pets last. */}
      <div className={`stack build-setup${anyList ? ' has-list' : ''}`} style={showIf(['hero', 'gear', 'pets', 'skins'])}>
        {/* Fixed to its title's height; the details open over the boxes below it (the page doesn't scroll, user 2026-12-13). */}
        <div className="setup-hero" style={placeOf('hero') ?? showIf(['hero'])}>
        <Panel id="battle.hero" title="Hero" aside={mobile ? undefined : <HeroInfo data={data} profile={bagProfile} heroId={heroId} />}>
          <HeroEditor data={data} profile={bagProfile} heroId={heroId} onHero={(id) => {
              reclassBag(id);
              if (editingEnemy) setBagProfile({ ...bagProfile, active_hero: id });
              else setBuildHero(id);
            }} update={updateBag} account={!editingEnemy} infoInHead={!mobile} onProfile={editingEnemy ? undefined : openProfile}
            {...(editingEnemy || !dualAllowed ? {} : { partnerId: layout.partner_hero ?? null, onPartner: (id: string | null) => editLayout((l) => ({ ...l, partner_hero: id ?? undefined })), partnerOptional: modeSection === 'testing', onSwap: swapHeroes })} maxed={!editingEnemy && maxAll} />
        </Panel>
        </div>
        {mobile ? (
          <>
            {gearBox()}
            {petsBox}
            {skinsBox}
            {linksBox}
          </>
        ) : wideBuild ? (
          // Wide screens: a narrow left column of Hero, Pets, Skins, Skill links, ending level with the bag box;
          // Gear goes in its own row under both (user, 2026-12-13).
          <>
            {petsBox}
            {skinsBox}
            {linksBox}
            {/* Compact Gear shares the column's free height with them, so every box has the same space round its pictures (tester, 2026-12-27). */}
            {gearView === 'compact' && <div className="build-gear compact">{gearBox()}</div>}
          </>
        ) : (
          <>
            {gearView === 'list' && gearBox()}
            {skinsView === 'list' && skinsBox}
            {linksView === 'list' && linksBox}
            {petsView === 'list' && petsBox}
            {(gearView === 'compact' || skinsView === 'compact' || linksView === 'compact') && (
              <div className={`slots-cluster${gearView === 'compact' ? '' : ' no-gear'}`}>
                {gearView === 'compact' && gearBox()}
                {(skinsView === 'compact' || linksView === 'compact') && (
                  <div className="cluster-right">
                    {skinsView === 'compact' && skinsBox}
                    {linksView === 'compact' && linksBox}
                  </div>
                )}
              </div>
            )}
            {petsView === 'compact' && petsBox}
          </>
        )}
      </div>
      {wideBuild && !mobile && gearView === 'list' && <div className="build-gear list">{gearBox()}</div>}
    </>
  );
}
