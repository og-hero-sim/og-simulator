/** Builds as codes to send and paste: my build, the enemy's, and an Arena opponent's. */
import { parse as parseYaml, stringify } from 'yaml';
import { applySetup, setupFromProfile } from '../../engine/layoutSetup';
import type { EnemyBuild, LayoutData } from '../../engine/model';
import { type SaveNote, readAccount, readBuild, writeAccount, writeBuild } from '../../engine/saves';
import { type CodeParts, decodeBuildCode, encodeBuildCode, mergeCodeParts } from '../../engine/saves/buildCode';
import { playerEnemy } from '../components/BattlePanel';
import { TEMP_BUILD, lastBuild } from '../saves';
import { withIds } from '../state/layoutOps';
import { DEFAULT_PROFILE } from './defaultProfile';
import type { BuildEdit } from './useBuildEdit';
import type { LoadedGame } from './useGameData';
import type { Loadouts } from './useLoadouts';
import type { Messages } from './useMessages';
import type { Saves } from './useSaves';

interface Inputs {
  dataRef: LoadedGame['dataRef'];
  saves: Saves;
  loadouts: Loadouts;
  edit: BuildEdit;
  messages: Messages;
  setSelected: (id: string | null) => void;
  setPinned: (key: string | null) => void;
}

/** What making and pasting codes does to the builds open now (not a hook: it keeps nothing of its own). */
export function buildCodes({ dataRef, saves, loadouts: { enemyBuild, enemyName }, edit: { editLayout, setEnemyBuild }, messages: { say, showNotes }, setSelected, setPinned }: Inputs) {
  const { account, setAccount, accountRef, v1Ref, adopt, layout, setLayout, layoutName, setLayoutName, setLayoutDirty } = saves;
  /**
   * Build codes (user, 2026-11-24): the open build as a short code with the chosen parts (and the full profile),
   * and a pasted code opened in its place. They replace build files.
   */
  const fileOf = (l: LayoutData) => parseYaml(writeBuild(l)) as Record<string, unknown>;
  const makeMyCode = (parts: CodeParts, withAccount: boolean) =>
    encodeBuildCode(fileOf({ ...layout, ...(layoutName ? { name: layoutName } : {}) }), parts, withAccount && account ? (parseYaml(writeAccount(account, null)) as Record<string, unknown>) : null);
  /** A code's build read like a saved file, with the parts it doesn't have taken from `current`. */
  const readCode = (code: string, current: LayoutData) => {
    const d = decodeBuildCode(code);
    const read = readBuild(stringify(d.build), { v1Profile: v1Ref.current, data: dataRef.current }, 'The build code');
    const merged = mergeCodeParts(fileOf(current), fileOf(read.layout), d.parts);
    const again = readBuild(stringify(merged), { v1Profile: v1Ref.current, data: dataRef.current }, 'The build code');
    return { decoded: d, layout: again.layout, notes: [...read.notes, ...again.notes.filter((n) => !read.notes.some((m) => m.message === n.message))] };
  };
  const doImportCode = (code: string, useAccount: boolean) => {
    try {
      const notes: SaveNote[] = [];
      const { decoded, layout: l, notes: readNotes } = readCode(code, layout);
      if (useAccount && decoded.account) {
        const acc = readAccount(stringify(decoded.account));
        notes.push(...acc.notes);
        accountRef.current = acc.profile;
        setAccount(acc.profile);
      }
      const a = adopt(l, 'the build code');
      notes.push(...readNotes, ...a.notes);
      // Into the temp build: nothing saved is changed until it's saved under a name.
      setLayout(withIds(a.layout));
      setLayoutName('');
      setLayoutDirty(false);
      lastBuild.set(TEMP_BUILD);
      setSelected(null);
      setPinned(null);
      const name = typeof decoded.build.name === 'string' ? `"${decoded.build.name}"` : 'the build';
      showNotes(`Imported ${name}`, notes);
      say(`Opened ${name} from the code in the temp build${useAccount && decoded.account ? ', with its profile as yours' : ''}. Save it to keep it.`);
    } catch (e) {
      say(`Couldn't import the code: ${(e as Error).message}`, true);
    }
  };

  /** The enemy's build as a code, and a code as the enemy's build. */
  const enemyFile = (b: EnemyBuild): LayoutData => ({ name: b.source_layout || enemyName, placements: b.placements, bag: b.bag, enhanced_cells: b.enhanced_cells, setup: setupFromProfile(b.profile) });
  const makeEnemyCode = (parts: CodeParts) => (enemyBuild ? encodeBuildCode(fileOf(enemyFile(enemyBuild)), parts, null) : '');
  const doImportEnemyCode = (code: string) => {
    if (!enemyBuild) return;
    try {
      const r = readCode(code, enemyFile(enemyBuild));
      const l = r.layout;
      setEnemyBuild((b) => ({
        ...b,
        source_layout: undefined,
        profile: applySetup(b.profile, l.setup),
        placements: l.placements,
        bag: l.bag,
        enhanced_cells: l.enhanced_cells,
      }));
      showNotes('Imported the build code', r.notes);
      say(`Opened the code as ${enemyName}'s build.`);
    } catch (e) {
      say(`Couldn't import the code: ${(e as Error).message}`, true);
    }
  };

  /** A build code someone shared as my Arena opponent: with the profile in the code if it has one, else my account. */
  const doImportOpponent = (code: string) => {
    try {
      const d = decodeBuildCode(code);
      const r = readBuild(stringify(d.build), { v1Profile: v1Ref.current, data: dataRef.current }, 'The build code');
      const l = r.layout;
      const theirs = d.account ? readAccount(stringify(d.account)) : null;
      const name = (l.name || 'Imported build').slice(0, 64);
      const build: EnemyBuild = {
        profile: applySetup(theirs?.profile ?? account ?? DEFAULT_PROFILE, l.setup),
        placements: l.placements,
        ...(l.bag ? { bag: l.bag } : {}),
        ...(l.enhanced_cells ? { enhanced_cells: l.enhanced_cells } : {}),
      };
      editLayout((cur) => ({ ...cur, battle: { ...(cur.battle ?? { mode: 'arena', seed: 1, runs: 1 }), mode: 'arena', enemy: playerEnemy(name, build) } }));
      showNotes('Imported the build code', [...r.notes, ...(theirs?.notes ?? [])]);
      say(`${name} is your Arena opponent${theirs ? ', with the profile from the code' : ''}.`);
    } catch (e) {
      say(`Couldn't import the code: ${(e as Error).message}`, true);
    }
  };
  return { makeMyCode, doImportCode, makeEnemyCode, doImportEnemyCode, doImportOpponent };
}
export type BuildCodes = ReturnType<typeof buildCodes>;
