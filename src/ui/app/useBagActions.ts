/** What you can do with the items of the bag being edited: put in, copy, move, turn, store, drag, remove, select. */
import { useRef, useState } from 'react';
import { findFirstFit, findNearestFit, footprintOf } from '../../engine/bag';
import { solidLayout } from '../../engine/combat/spawns';
import type { GameData, Gear, Item } from '../../engine/loader';
import { buildLoadout, nextGearDef } from '../../engine/loadout';
import { useDragOff } from '../components/DragOff';
import { type DragItem, useDragLook, useDropTarget } from '../drag';
import { type Landing, dropInBag, dropInBin, firstSpot, gearLanding, groupLanding, keyOnGroup, keyOnSelected, landing, lookOf, missingGear, stashedIds } from '../state/bagEdit';
import { reclassMask } from '../state/bagSizes';
import { type KeyAction, type UiLayout, addPlacement, addStored, moveBy, removePlacement, toStorage, updateStored } from '../state/layoutOps';
import type { BuildEdit } from './useBuildEdit';
import type { ItemBoxState } from './useItemBox';
import type { Loadouts } from './useLoadouts';
import type { Messages } from './useMessages';
import type { Selection } from './useSelection';

interface Inputs {
  data: GameData | null;
  loadouts: Loadouts;
  editBag: BuildEdit['editBag'];
  selection: Selection;
  itemBox: ItemBoxState;
  say: Messages['say'];
  mobile: boolean;
}

export function useBagActions({ data, loadouts, editBag, selection, itemBox, say, mobile }: Inputs) {
  const { loadout, bagLayout, bagProfile } = loadouts;
  const { selected, setSelected, extra, setExtra, flashStashed } = selection;
  const { setPinned, selectPlaced } = itemBox;
  const [maskEdit, setMaskEdit] = useState(false);
  const [enhanceEdit, setEnhanceEdit] = useState(false);
  // Held items of the Build tab's bag and lists look like this under the pointer.
  useDragLook('build', (d) => (loadout ? lookOf(loadout, d) : null));
  // Dropped in another box of the page (or in the gap nearest to one): the item is removed (user, 2026-10-20).
  // Inside the Bag box (or nearest to it), off the bag and the storage: it goes back.
  const bagBoxRef = useRef<HTMLDivElement>(null);
  useDropTarget(bagBoxRef, { accepts: (d) => d.kind !== 'item' && d.scope === 'build', drop: () => {} });
  useDragOff('build', (d) => onTrashRef.current(d));
  const onTrashRef = useRef<(d: DragItem) => void>(() => {});

  const defOf = (id: string): Item | Gear | undefined => data?.items.get(id) ?? data?.gear.get(id);

  const focusBag = () => setTimeout(() => document.querySelector<HTMLElement>('.bag')?.focus(), 0);

  /** An item or gear piece as it would be placed now (gear at the rarity it's equipped at). */
  const placeDef = (itemId: string) => (loadout && data?.gear.has(itemId) ? nextGearDef(loadout, itemId) : defOf(itemId));

  /** Clicked in a list (or Place on a gear piece): it goes straight into the first free spot, turned if it has to be. */
  const startPlacing = (itemId: string, supply = false) => {
    const def = placeDef(itemId);
    const fp = def ? footprintOf(def) : null;
    if (!fp || !loadout) {
      say(`${def?.name ?? itemId} has no shape yet. Enter it in the item editor.`, true);
      return;
    }
    setMaskEdit(false);
    setEnhanceEdit(false);
    // Pet spawns are shadows: the item goes over them and they move (user, 2026-12-14).
    const at = firstSpot(solidLayout(loadout.data, loadout.layout), fp);
    if (!at) {
      say(`No room for ${def!.name} in the bag, whichever way it's turned. Make room, or drag it in or to the storage.`, 'brief');
      return;
    }
    const { layout: next, id } = addPlacement(bagLayout, { item: itemId, ...at, supply });
    editBag(() => next);
    selectPlaced(id);
    // Phones stay where they are, so the next item can be tapped right away: its details are in the Item box under the list (Discord, 2026-12-29).
    if (!mobile) focusBag();
  };

  /**
   * Ctrl+C / Ctrl+D: another of each selected item, in the free spot nearest the one it copies; with no room, right over the one it
   * copies (user, 2026-10-22: no warning, they can be moved apart). Gear isn't copied.
   */
  const duplicateSelected = () => {
    if (!data || !bagProfile) return;
    let l = bagLayout;
    const made: string[] = [];
    let gear = 0;
    for (const id of [selected, ...extra]) {
      const placedIt = l.placements.find((x) => x.id === id);
      const it = placedIt ?? l.storage?.find((x) => x.id === id);
      if (!it) continue;
      if (data.gear.has(it.item)) {
        gear++;
        continue;
      }
      const def = placeDef(it.item);
      const fp = def ? footprintOf(def) : null;
      if (!fp) continue;
      // The copy is turned like the one it copies (user, 2026-11-06).
      const rotation = it.rotation ?? 0;
      // Next to the one it copies (user, 2026-12-12); a stored item's copy just goes in the first free spot.
      const lay = solidLayout(data, buildLoadout(data, bagProfile, l).layout);
      const free = placedIt ? findNearestFit(lay, fp, rotation, placedIt) : findFirstFit(lay, fp, rotation);
      const at = free ? { ...free, rotation } : placedIt ? { x: placedIt.x, y: placedIt.y, rotation } : { x: 0, y: 0, rotation };
      const r = addPlacement(l, { item: it.item, x: at.x, y: at.y, rotation: at.rotation, supply: !!it.supply });
      l = r.layout;
      made.push(r.id);
    }
    if (gear && !made.length) return say("Gear can't be copied: equip another piece in the Gear box.", true);
    if (!made.length) return;
    editBag(() => l);
    setSelected(made[0]!);
    setExtra(made.slice(1));
  };
  /** Ctrl+click: add an item to the selection, or take it out. */
  const shiftSelect = (id: string) => {
    const all = [selected, ...extra].filter((x): x is string => !!x);
    if (all.includes(id)) {
      const rest = all.filter((x) => x !== id);
      setSelected(rest[0] ?? null);
      setExtra(rest.slice(1), true);
    } else {
      setSelected(id);
      setExtra(all, true);
    }
    setPinned(null);
    // Ctrl+click doesn't focus the bag on its own: without this, Escape, arrows and Delete went nowhere.
    focusBag();
  };
  /** Shift+drag a box: those items are selected. */
  const boxSelect = (ids: string[]) => {
    setSelected(ids[0] ?? null);
    setExtra(ids.slice(1));
    setPinned(null);
    focusBag();
  };
  /**
   * A gear piece picked in the Gear box goes in by itself (user, 2026-12-12): into the old piece's spot when it fits
   * there, else the nearest free spot, else the storage box (flashed there, like deleted pet items). `from` = the
   * old piece in the bag (taken out); `to` = the new piece to put in (null: only take the old one out).
   */
  const swapGear = (from: string | null, to: string | null) => {
    if (!data || !loadout) return;
    const old = from ? bagLayout.placements.find((x) => x.item === from) : undefined;
    const fp = to && placeDef(to) ? footprintOf(placeDef(to)!) : null;
    if (!old && !fp) return;
    // Decided on the bag as it is now (the old piece still in it); applied to the bag as it is by then, since the
    // Gear box's own change to the build came just before (user, 2026-11-06).
    const at = fp ? gearLanding(solidLayout(loadout.data, loadout.layout), fp, old && { id: old.id, x: old.x, y: old.y, rotation: old.rotation ?? 0 }) : null;
    const id = fp ? addPlacement(bagLayout, { item: to!, x: 0, y: 0, rotation: 0, supply: false }).id : null;
    editBag((l) => {
      const now = old ? l.placements.find((x) => x.id === old.id) : undefined;
      const rest = now ? removePlacement(l, now.id) : l;
      if (!id) return rest;
      if (at) return addPlacement(rest, { id, item: to!, x: at.x, y: at.y, rotation: at.rotation, supply: false }).layout;
      return { ...rest, storage: [...(rest.storage ?? []), { id, item: to!, x: 1, y: 1, rotation: 0, supply: false }] };
    });
    if (id && at) selectPlaced(id);
    if (id && !at) flashStashed([id]);
  };
  /** These gear pieces put in a bag: each in the first free spot, or in the storage if there's no room (those ids come back as `stashed`). */
  const withGear = (start: UiLayout, ids: string[]) => {
    let l = start;
    const stashed: string[] = [];
    if (data && bagProfile)
      for (const item of ids) {
        const fp = placeDef(item) ? footprintOf(placeDef(item)!) : null;
        if (!fp) continue;
        const at = gearLanding(solidLayout(data, buildLoadout(data, bagProfile, l).layout), fp);
        if (at) l = addPlacement(l, { item, x: at.x, y: at.y, rotation: at.rotation, supply: false }).layout;
        else {
          const r = addStored(l, item, 1, 1);
          l = r.layout;
          stashed.push(r.id);
        }
      }
    return { layout: l, stashed };
  };
  /** "Place all" in the Bag box (user, 2026-12-14): each equipped piece missing from the bag and storage goes in, or to storage if there's no room. */
  const placeAllGear = (ids: string[]) => {
    const { layout: l, stashed } = withGear(bagLayout, ids);
    editBag(() => l);
    flashStashed(stashed);
  };
  /** A new build's bag: the equipped gear is already in it (Discord suggestion, 2026-12-31). */
  const withAllGear = (l: UiLayout): UiLayout => (data && bagProfile ? withGear(l, missingGear({ data, profile: bagProfile, entries: new Map() })).layout : l);
  /** A hero of another class: a class bag (x26, x32, x38) becomes that class's bag of the same size. */
  const reclassBag = (heroId: string | null) => {
    const mask = data && reclassMask(data, bagLayout.bag?.mask, loadout?.hero?.id, heroId);
    if (mask) editBag((l) => ({ ...l, bag: { mask } }));
  };

  /** Where a held item lands in the bag (its held cell over x, y), kept within reach. */
  const dropTarget = (drag: DragItem, x: number, y: number): Landing | null => {
    if (!loadout) return null;
    // One of several selected items held: the whole group moves (and turns) with it.
    const group = groupDragged(drag);
    if (group) return groupLanding(bagLayout, loadout, group, drag, x, y);
    return landing(loadout, drag, x, y);
  };
  /** Every selected item when the held one is one of several selected in the bag, else null. */
  const groupDragged = (drag: DragItem): string[] | null =>
    drag.kind === 'placed' && extra.length && selected && (drag.id === selected || extra.includes(drag.id)) ? [selected, ...extra] : null;
  const refuseGroup = (what: string) => say(`Can't ${what} the selected items there: they'd go off the bag or onto another item.`, true);

  const onKey = (action: KeyAction) => {
    if (!selected || !loadout) return;
    // Several selected: arrows and space move and turn them as one piece (refused when it wouldn't fit).
    if (extra.length && (moveBy(action) || action === 'rotate')) {
      const r = keyOnGroup(bagLayout, loadout, [selected, ...extra], action);
      if (!r) return;
      if (!r.valid) return refuseGroup(action === 'rotate' ? 'turn' : 'move');
      editBag(() => r.layout);
      return;
    }
    // Several selected: Delete removes them all.
    if (extra.length && action !== 'cancel' && action !== 'place') {
      let l = bagLayout;
      for (const id of [selected, ...extra]) {
        const r = keyOnSelected(l, loadout, id, action);
        if (r?.layout) l = r.layout;
      }
      editBag(() => l);
      if (action === 'remove') {
        flashStashed(stashedIds(l, [selected, ...extra]));
        setSelected(null);
        setPinned(null);
      }
      return;
    }
    const r = keyOnSelected(bagLayout, loadout, selected, action);
    if (!r) return;
    if (r.layout) {
      const next = r.layout;
      editBag(() => next);
      if (action === 'remove') flashStashed(stashedIds(next, [selected]));
    }
    setSelected(r.selected);
    if (!r.selected) setPinned(null);
  };

  /** Dropped on the bag with its held cell over (x, y). */
  const onDrop = (drag: DragItem, x: number, y: number) => {
    // Dragging one of several selected items moves (and turns) them all as one piece, or nothing if it won't fit.
    const group = groupDragged(drag);
    if (group && loadout) {
      const g = groupLanding(bagLayout, loadout, group, drag, x, y);
      if (g?.valid) editBag(() => g.layout);
      else if (g) refuseGroup('drop');
      focusBag();
      return;
    }
    const at = dropTarget(drag, x, y);
    if (!at) return;
    const r = dropInBag(bagLayout, drag, at);
    editBag(() => r.layout);
    if (drag.kind === 'item' && r.selected) selectPlaced(r.selected, true);
    else setSelected(r.selected);
    setExtra([]);
    focusBag();
  };
  /** Dropped in the storage box with its top-left corner at (fx, fy). */
  const onStore = (drag: DragItem, fx: number, fy: number) => {
    if (drag.kind === 'placed') editBag((l) => updateStored(toStorage(l, drag.id, fx, fy), drag.id, { rotation: drag.rotation }));
    else if (drag.kind === 'stored') editBag((l) => updateStored(l, drag.id, { x: fx, y: fy, rotation: drag.rotation }));
    else {
      const def = placeDef(drag.id);
      if (!def || !footprintOf(def)) return;
      const { layout: next, id } = addStored(bagLayout, drag.id, fx, fy);
      editBag(() => updateStored(next, id, { rotation: drag.rotation, supply: !!drag.supply }));
      selectPlaced(id, true);
      return;
    }
    setSelected(drag.id);
  };
  /** Dropped outside the Bag box: removed. */
  const onTrash = (drag: DragItem) => {
    const next = dropInBin(bagLayout, drag, loadout ?? undefined);
    editBag(() => next);
    flashStashed(stashedIds(next, [drag.id]));
    if (selected === drag.id) {
      setSelected(null);
      setPinned(null);
    }
  };
  onTrashRef.current = onTrash;
  /** How a held item looks (the Build tab's bag and lists; the Battle tab draws its own). */
  const lookBuild = (d: DragItem) => (loadout ? lookOf(loadout, d) : null);
  return {
    maskEdit, setMaskEdit, enhanceEdit, setEnhanceEdit, bagBoxRef, defOf, placeDef, startPlacing, duplicateSelected, shiftSelect, boxSelect,
    swapGear, placeAllGear, withAllGear, reclassBag, dropTarget, onKey, onDrop, onStore, onTrash, lookBuild,
  };
}
export type BagActions = ReturnType<typeof useBagActions>;
