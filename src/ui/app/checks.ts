/** What the Checks can do: fix a problem with one click, fix them all, or go to what a check is about. */
import { footprintOf } from '../../engine/bag';
import { type LoadoutIssue, buildLoadout } from '../../engine/loadout';
import type { Profile } from '../../engine/model';
import { showBox } from '../components/Panel';
import type { IssueAction } from '../components/StatsPanel';
import { type FixContext, fixAll, fixesFor, placeOfIssue } from '../state/issueFixes';
import type { UiLayout } from '../state/layoutOps';
import type { ShownBuild } from './shownBuild';
import type { BagActions } from './useBagActions';
import type { BuildEdit } from './useBuildEdit';
import type { ItemBoxState } from './useItemBox';
import type { Loadouts } from './useLoadouts';
import type { Messages } from './useMessages';
import type { Navigation } from './useNavigation';
import type { Selection } from './useSelection';

interface Inputs {
  build: ShownBuild;
  loadouts: Loadouts;
  placeDef: BagActions['placeDef'];
  editBag: BuildEdit['editBag'];
  updateBag: (fn: (p: Profile) => void) => void;
  selection: Selection;
  setQuiet: ItemBoxState['setQuiet'];
  goStep: Navigation['goStep'];
  say: Messages['say'];
}

export function buildChecks({ build: { data, loadout, bagProfile }, loadouts: { issues, supplyIds }, placeDef, editBag, updateBag, selection: { setSelected, setExtra }, setQuiet, goStep, say }: Inputs) {
  // One-click fixes on the checks (tester, 2026-12-14): Fix all applies each check's only fix; where there are
  // several (move it or store it, buy it or remove it…) the player picks on the check.
  const fixCtx: FixContext = {
    loadout,
    rebuild: (l) => buildLoadout(data, bagProfile, l).layout,
    footprint: (id) => {
      const d = placeDef(id);
      return d ? footprintOf(d) : null;
    },
    supplyIds,
  };
  const runFixes = (layoutFix: ((l: UiLayout) => UiLayout) | null | undefined, profileFix: ((p: Profile) => void) | null | undefined) => {
    if (layoutFix) editBag(layoutFix);
    if (profileFix) updateBag(profileFix);
  };
  const issueActions = (i: LoadoutIssue): IssueAction[] => fixesFor(i, fixCtx).map((f) => ({ label: f.label, run: () => runFixes(f.layout, f.profile) }));
  /** To what a check is about: its page or step, then its box lights up and its item is selected. */
  const goToIssue = (i: LoadoutIssue) => {
    const at = placeOfIssue(i);
    goStep(at.step);
    if (at.item) {
      setSelected(at.item);
      setExtra([]);
      setQuiet(null);
    }
    showBox(at.box);
  };
  const fixAllIssues = () => {
    const r = fixAll(issues, fixCtx);
    runFixes(r.layout, r.profile);
    if (r.applied) say(`Fixed ${r.applied} check${r.applied === 1 ? '' : 's'}${r.choices ? `; ${r.choices} need${r.choices === 1 ? 's' : ''} you to pick a fix` : ''}.`);
    else if (r.choices) say(`Pick a fix on ${r.choices === 1 ? 'the check' : `each of the ${r.choices} checks`}.`);
    return r.choices;
  };
  return { issueActions, goToIssue, fixAllIssues };
}
export type BuildChecks = ReturnType<typeof buildChecks>;
