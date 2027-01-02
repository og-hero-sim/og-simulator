/** My account and the open build: loading them, keeping unsaved changes, and saving the account by itself. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GameMode, LayoutData, Profile } from '../../engine/model';
import { type SaveNote, accountToProfile, adoptLegacy, profileToAccount, readAccount, readBuild, writeAccount, writeBuild } from '../../engine/saves';
import { type SaveStore, TEMP_BUILD, lastBuild, readDraft, tempBuild, writeDraft } from '../saves';
import { type UiLayout, withIds } from '../state/layoutOps';
import type { LoadedGame } from './useGameData';
import type { Messages } from './useMessages';

type Raw = Record<string, unknown>;

/** The account-wide part of a profile, normalised: HP / ATK / Block, heroes with stars, links and blessings, owned pets and skins with stars, auras. */
export const accountOf = (p: Profile): Profile => accountToProfile(profileToAccount(p));

interface Inputs {
  store: SaveStore;
  game: LoadedGame;
  messages: Messages;
  setSelected: (id: string | null) => void;
  setPinned: (key: string | null) => void;
}

export function useSaves({ store, game: { snap, data, dataRef }, messages: { say, setMessage, showNotes }, setSelected, setPinned }: Inputs) {
  /** The account: heroes I own with stars and links, auras. Saved automatically. */
  const [account, setAccount] = useState<Profile | null>(null);
  /** The version-1 profile the account came from (older builds are completed from it). */
  const [migratedFromV1, setMigratedFromV1] = useState<Raw | null>(null);
  const v1Ref = useRef<Raw | null>(null);
  v1Ref.current = migratedFromV1;
  /** The account as of now, for loading builds (an older build's own stars and blessings move into it). */
  const accountRef = useRef<Profile | null>(null);
  accountRef.current = account ?? accountRef.current;
  /** The account text last saved (or loaded), so only real changes are written. */
  const savedAccount = useRef<string | null>(null);
  const [builds, setBuilds] = useState<string[]>([]);
  /** The game mode each saved build was made for (builds without one aren't in it). */
  const [buildModes, setBuildModes] = useState<Record<string, GameMode>>({});
  const [layout, setLayout] = useState<UiLayout>({ placements: [] });
  const [layoutName, setLayoutName] = useState('');
  const [layoutDirty, setLayoutDirty] = useState(false);

  /**
   * A build read from a file, with what an older file saved per build (blessings, pet and skin stars, HP / ATK /
   * Block) moved into the account where it has none yet (notes say what moved, and what differed).
   */
  const adopt = useCallback((layout: LayoutData, what: string): { layout: LayoutData; notes: SaveNote[] } => {
    const acc = accountRef.current;
    if (!acc) return { layout, notes: [] };
    const d = dataRef.current;
    const a = adoptLegacy(
      acc,
      layout,
      what,
      (kind, id) => (kind === 'hero' ? d?.heroes.get(id)?.name : kind === 'pet' ? d?.pets.get(id)?.name : d?.skins.get(id)?.name) ?? id,
      (id) => d?.blessings.get(id)?.name ?? id,
    );
    if (a.changed) {
      accountRef.current = a.account;
      setAccount(a.account);
    }
    return { layout: a.layout, notes: a.notes };
  }, []);

  /** A saved build as the app uses it (any file version). */
  const loadBuild = useCallback(
    async (name: string) => {
      const r = readBuild(await store.readBuild(name), { v1Profile: v1Ref.current, data: dataRef.current }, `"${name}"`);
      return { layout: withIds(r.layout), notes: r.notes };
    },
    [store],
  );
  /** A saved build to edit: read, with its older per-build values moved into the account. */
  const loadMine = useCallback(
    async (name: string) => {
      const r = await loadBuild(name);
      const a = adopt(r.layout, `"${name}"`);
      return { layout: withIds(a.layout), notes: [...r.notes, ...a.notes] };
    },
    [loadBuild, adopt],
  );

  /** Open a saved build; its notes are shown (or added to `collect`, to show with others). */
  const openLayout = useCallback(
    async (name: string, collect?: SaveNote[]) => {
      try {
        const r = await loadMine(name);
        // Loading a build only changes MY build: the enemy (battle settings) already set up stays, so I can
        // pair any build of mine with any enemy. The first load (nothing set up yet) takes the file's battle too.
        setLayout((cur) => (cur.battle ? { ...r.layout, battle: cur.battle } : r.layout));
        setLayoutName(name);
        setLayoutDirty(false);
        lastBuild.set(name);
        setSelected(null);
        if (collect) collect.push(...r.notes);
        else showNotes(`Loaded "${name}"`, r.notes);
      } catch (e) {
        say(`Couldn't load "${name}": ${(e as Error).message}`, true);
      }
    },
    [loadMine],
  );

  /** Open the temp build (a scratch build that isn't in the list; empty if there's none yet). */
  const openTemp = useCallback((collect?: SaveNote[]) => {
    const t = tempBuild.read();
    const read = t ? readBuild(t.text, { v1Profile: v1Ref.current, data: dataRef.current }, 'The temp build') : null;
    const a = read ? adopt(read.layout, 'the temp build') : null;
    const r = read && a ? { layout: a.layout, notes: [...read.notes, ...a.notes] } : null;
    setLayout((cur) => {
      const base: UiLayout = r ? withIds(r.layout) : { placements: [], ...(cur.hero ? { hero: cur.hero } : {}), ...(cur.setup ? { setup: cur.setup } : {}) };
      return cur.battle ? { ...base, battle: cur.battle } : base;
    });
    setLayoutName('');
    setLayoutDirty(false);
    lastBuild.set(TEMP_BUILD);
    setSelected(null);
    setPinned(null);
    if (r && collect) collect.push(...r.notes);
    else if (r) showNotes('Opened the temp build', r.notes);
  }, [adopt]);

  // First load: the account, then my unsaved changes if I left any, else the last build I had open (or the example).
  const started = useRef(false);
  useEffect(() => {
    if (!snap || !data || started.current) return;
    started.current = true;
    void (async () => {
      const draft = readDraft();
      let acc = readAccount(null);
      try {
        acc = readAccount(await store.readAccount());
      } catch (e) {
        say(`Couldn't read ${store.where()}: ${(e as Error).message}`, true);
      }
      v1Ref.current = acc.migratedFromV1;
      accountRef.current = acc.profile;
      setMigratedFromV1(acc.migratedFromV1);
      savedAccount.current = writeAccount(acc.profile, acc.migratedFromV1);
      const names = await store.listBuilds().catch(() => [] as string[]);
      setBuilds(names);
      const notes = [...acc.notes];
      // Unsaved changes to a new build (before the temp build existed) become the temp build.
      if (draft && !draft.name) {
        if (!tempBuild.read()) tempBuild.write(draft.text);
        writeDraft(null);
        openTemp(notes);
      } else if (draft) {
        const r = readBuild(draft.text, { v1Profile: acc.migratedFromV1, data: dataRef.current }, 'Your unsaved changes');
        const a = adopt(r.layout, `your unsaved changes to "${draft.name}"`);
        notes.push(...r.notes, ...a.notes);
        setLayout(withIds(a.layout));
        setLayoutName(draft.name);
        setLayoutDirty(true);
        const when = draft.at ? new Date(draft.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
        say(`Brought back your unsaved changes${draft.name ? ` to "${draft.name}"` : ''}`, false, {
          label: 'Discard them',
          run: () => {
            writeDraft(null);
            if (draft.name && names.includes(draft.name)) void openLayout(draft.name);
            else openTemp();
            setMessage(null);
          },
        }, when && `From ${when}`);
      } else {
        const last = lastBuild.get();
        const pick = last && names.includes(last) ? last : last !== TEMP_BUILD && names.includes('example') ? 'example' : null;
        // Its notes (what moved into the account) are shown with the account's.
        if (pick) await openLayout(pick, notes);
        else openTemp(notes);
      }
      showNotes('Your saved files were updated to the new format', notes);
      setAccount(accountRef.current ?? acc.profile);
    })();
  }, [snap, data, store, openLayout, openTemp, adopt]);

  // The account saves itself (it's the same for every build).
  const accountText = useMemo(() => (account ? writeAccount(account, migratedFromV1) : null), [account, migratedFromV1]);
  useEffect(() => {
    if (!accountText || savedAccount.current === null || accountText === savedAccount.current) return;
    const t = setTimeout(() => {
      store
        .writeAccount(accountText)
        .then(() => void (savedAccount.current = accountText))
        .catch((e: Error) => say(`Couldn't save the account to ${store.where()}: ${e.message}`, true));
    }, 400);
    return () => clearTimeout(t);
  }, [accountText, store]);

  // Unsaved build changes are kept in this browser, so closing the tab doesn't lose them.
  // The temp build is kept as it's edited.
  useEffect(() => {
    if (!account) return;
    if (!layoutName) {
      writeDraft(null);
      const t = setTimeout(() => tempBuild.write(writeBuild(layout)), 300);
      return () => clearTimeout(t);
    }
    if (!layoutDirty) return writeDraft(null);
    const t = setTimeout(() => writeDraft({ name: layoutName, text: writeBuild(layout), at: new Date().toISOString() }), 300);
    return () => clearTimeout(t);
  }, [account, layout, layoutDirty, layoutName]);
  /** Unsaved changes to a saved build (the temp build is never "unsaved": it's kept as it's edited). */
  const unsaved = layoutDirty && !!layoutName;

  // Closing or reloading the tab with unsaved build changes asks first (the browser's own "Leave site?" box).
  useEffect(() => {
    if (!unsaved) return;
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [unsaved]);
  return {
    account, setAccount, migratedFromV1, setMigratedFromV1, v1Ref, accountRef, savedAccount, accountText, adopt,
    builds, setBuilds, buildModes, setBuildModes, loadBuild, openLayout, openTemp,
    layout, setLayout, layoutName, setLayoutName, layoutDirty, setLayoutDirty, unsaved,
  };
}
export type Saves = ReturnType<typeof useSaves>;
