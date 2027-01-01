/** The saved builds as files: save, rename, delete, and their bags for the build list. */
import { useState } from 'react';
import { parse as parseYaml, stringify } from 'yaml';
import { setupFromProfile } from '../../engine/layoutSetup';
import type { GameData } from '../../engine/loader';
import type { GameMode, LayoutData } from '../../engine/model';
import { gameModeOf, writeBuild } from '../../engine/saves';
import { MODES } from '../components/Sidebar';
import { type SaveStore, TEMP_BUILD, lastBuild, tempBuild } from '../saves';
import { buildContentNames } from '../state/buildContents';
import type { BuildEdit } from './useBuildEdit';
import type { Loadouts } from './useLoadouts';
import type { Messages } from './useMessages';
import type { Saves } from './useSaves';

interface Inputs {
  store: SaveStore;
  data: GameData | null;
  saves: Saves;
  loadouts: Loadouts;
  setEnemyBuild: BuildEdit['setEnemyBuild'];
  say: Messages['say'];
}

export function useBuildFiles({ store, data, saves, loadouts: { enemyBuild, enemyName }, setEnemyBuild, say }: Inputs) {
  const { setBuilds, buildModes, setBuildModes, layout, setLayout, layoutName, setLayoutName, setLayoutDirty } = saves;
  /** The build list shows each build's bag (remembered in this browser). */
  const [previewOn, setPreviewOn] = useState(() => {
    try {
      return localStorage.getItem('og-sim/preview-bags') === '1';
    } catch {
      return false;
    }
  });
  /** Saved builds' files, read when the list opens with previews on. */
  const [previewTexts, setPreviewTexts] = useState<Record<string, string>>({});
  /** The names of what's in each saved build, for the build list's search. */
  const [buildContents, setBuildContents] = useState<Record<string, string[]>>({});

  const togglePreview = () => {
    const next = !previewOn;
    setPreviewOn(next);
    try {
      localStorage.setItem('og-sim/preview-bags', next ? '1' : '0');
    } catch {
      /* a convenience only */
    }
  };

  const setBuildMode = (name: string, mode: GameMode | undefined) =>
    setBuildModes(({ [name]: _, ...rest }) => (mode ? { ...rest, [name]: mode } : rest));
  const addBuildName = (name: string) => setBuilds((b) => (b.includes(name) ? b : [...b, name].sort()));

  /** Save the enemy's build as its own build (so it can be loaded for either side later). */
  const doSaveEnemyBuild = async (name: string, picked?: GameMode | null): Promise<boolean> => {
    if (!enemyBuild) return false;
    try {
      const mode = picked === undefined ? buildModes[name] : (picked ?? undefined);
      const file: LayoutData = { name, ...(mode ? { game_mode: mode } : {}), placements: enemyBuild.placements, bag: enemyBuild.bag, enhanced_cells: enemyBuild.enhanced_cells, setup: setupFromProfile(enemyBuild.profile) };
      await store.writeBuild(name, writeBuild(file));
      setEnemyBuild((b) => ({ ...b, source_layout: name }));
      addBuildName(name);
      setBuildMode(name, mode);
      say(`Saved ${enemyName}'s build to ${store.where(name)}`);
      return true;
    } catch (e) {
      say(`Couldn't save: ${(e as Error).message}`, true);
      return false;
    }
  };
  const doDeleteLayout = async (name: string) => {
    try {
      await store.deleteBuild(name);
      setBuilds((b) => b.filter((l) => l !== name));
      // Deleting the open build leaves its bag open as the temp build.
      if (layoutName === name) {
        setLayoutName('');
        setLayoutDirty(false);
        lastBuild.set(TEMP_BUILD);
      }
      say(`Deleted ${store.where(name)}`);
    } catch (e) {
      say(`Couldn't delete "${name}": ${(e as Error).message}`, true);
    }
  };

  /** `picked`: the game mode chosen while naming it (null = any); left out, the saved build keeps the one it has. */
  const doSaveLayout = async (name: string, picked?: GameMode | null): Promise<boolean> => {
    try {
      const mode = picked === undefined ? buildModes[name] : (picked ?? undefined);
      const next = { ...layout, name, game_mode: mode };
      await store.writeBuild(name, writeBuild(next));
      // Saving the temp build under a name moves it into the list.
      if (!layoutName) tempBuild.write(null);
      setLayout(next);
      setLayoutName(name);
      setLayoutDirty(false);
      lastBuild.set(name);
      addBuildName(name);
      setBuildMode(name, mode);
      say(`Saved ${store.where(name)}`);
      return true;
    } catch (e) {
      say(`Couldn't save: ${(e as Error).message}`, true);
      return false;
    }
  };

  /** Rename a saved build (the file is written under the new name, then the old one is deleted), and set its game mode. */
  const doRename = async (from: string, to: string, mode: GameMode | null) => {
    try {
      // The file is copied as it is (an older build keeps its own values until it's opened), with the new name.
      const raw: unknown = parseYaml(await store.readBuild(from));
      const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
      const { game_mode: _old, ...kept } = obj;
      await store.writeBuild(to, stringify({ ...kept, name: to, ...(mode ? { game_mode: mode } : {}) }, { lineWidth: 0 }));
      if (to !== from) await store.deleteBuild(from);
      if (to !== from) setBuildMode(from, undefined);
      setBuildMode(to, mode ?? undefined);
      setBuilds((b) => [...b.filter((x) => x !== from && x !== to), to].sort());
      if (layoutName === from) {
        setLayoutName(to);
        setLayout((l) => ({ ...l, name: to, game_mode: mode ?? undefined }));
        lastBuild.set(to);
      }
      setPreviewTexts((t) => {
        const { [from]: text, ...rest } = t;
        return text ? { ...rest, [to]: text } : rest;
      });
      say(to === from ? `"${to}" is now for ${mode ? MODES.find((m) => m.id === mode)!.label : 'any game mode'}.` : `Renamed "${from}" to "${to}".`);
    } catch (e) {
      say(`Couldn't rename "${from}": ${(e as Error).message}`, true);
    }
  };
  const loadPreviews = async () => {
    const names = await store.listBuilds().catch(() => [] as string[]);
    const out: Record<string, string> = {};
    for (const n of names) {
      try {
        out[n] = await store.readBuild(n);
      } catch {
        /* no preview for it */
      }
    }
    setPreviewTexts(out); // also for names only: the switch to bag pictures is in the open list
    if (data) setBuildContents(Object.fromEntries(Object.entries(out).map(([n, text]) => [n, buildContentNames(text, data)])));
    setBuildModes(Object.fromEntries(Object.entries(out).flatMap(([n, text]) => (gameModeOf(text) ? [[n, gameModeOf(text)!]] : []))));
  };
  return { previewOn, togglePreview, previewTexts, buildContents, loadPreviews, doSaveEnemyBuild, doDeleteLayout, doSaveLayout, doRename };
}
export type BuildFiles = ReturnType<typeof useBuildFiles>;
