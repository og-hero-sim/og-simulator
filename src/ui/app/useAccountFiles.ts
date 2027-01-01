/** Exporting the account with every saved build as one .zip, and importing one. */
import { useState } from 'react';
import { type SaveNote, readAccount, readBuild, writeAccount, writeBuild } from '../../engine/saves';
import type { SaveStore } from '../saves';
import { type AccountImport, accountArchive, downloadBytes, looksLikeBuild, readAccountArchive } from '../state/accountArchive';
import { unzipFiles } from '../state/zip';
import type { LoadedGame } from './useGameData';
import type { Messages } from './useMessages';
import type { Saves } from './useSaves';

export function useAccountFiles({ store, game: { dataRef, refresh }, saves, messages: { say, showNotes } }: { store: SaveStore; game: LoadedGame; saves: Saves; messages: Messages }) {
  const { account, setAccount, migratedFromV1, setMigratedFromV1, v1Ref, accountRef, savedAccount, adopt, setBuilds, openLayout, layoutName, layoutDirty } = saves;
  const [importing, setImporting] = useState<(AccountImport & { file: string; replaceAccount: boolean }) | null>(null);
  /** Export account asks first: it downloads a .zip (user, 2026-12-12). */
  const [askExport, setAskExport] = useState(false);

  /** Everything (account and every saved build) as one .zip. */
  const doExportAccount = async () => {
    if (!account) return;
    try {
      const names = await store.listBuilds();
      const saved = await Promise.all(names.map(async (name) => ({ name, text: await store.readBuild(name) })));
      const { filename, bytes } = accountArchive(writeAccount(account, migratedFromV1), saved, new Date(), await store.listEdits());
      downloadBytes(filename, bytes);
      say(`Exported your account and ${saved.length} build${saved.length === 1 ? '' : 's'} as ${filename}.${layoutDirty ? ' Unsaved changes to the open build aren\'t in it.' : ''}`);
    } catch (e) {
      say(`Couldn't export: ${(e as Error).message}`, true);
    }
  };
  /** Read an account export (or a profile.yaml) and ask what to do with it. */
  const doPickAccountFile = async (file: File) => {
    try {
      let imp: AccountImport;
      if (/\.zip$/i.test(file.name)) imp = readAccountArchive(await unzipFiles(new Uint8Array(await file.arrayBuffer())));
      else {
        const text = await file.text();
        if (looksLikeBuild(text)) throw new Error('that is a build file: builds are shared as codes now (Import on the Build tab)');
        imp = { accountText: text, builds: [], edits: [], notes: [] };
      }
      if (!imp.accountText && imp.builds.length === 0 && imp.edits.length === 0) throw new Error('it has no profile.yaml, builds/ or edits/ folder');
      setImporting({ ...imp, file: file.name, replaceAccount: !!imp.accountText });
    } catch (e) {
      say(`Couldn't import ${file.name}: ${(e as Error).message}`, true);
    }
  };
  const doImportAccount = async (imp: NonNullable<typeof importing>) => {
    setImporting(null);
    const notes: SaveNote[] = imp.notes.map((message) => ({ level: 'info', message }));
    try {
      let v1 = v1Ref.current;
      if (imp.replaceAccount && imp.accountText) {
        const acc = readAccount(imp.accountText);
        notes.push(...acc.notes);
        const text = writeAccount(acc.profile, acc.migratedFromV1);
        await store.writeAccount(text);
        savedAccount.current = text;
        v1 = acc.migratedFromV1;
        v1Ref.current = v1;
        setMigratedFromV1(v1);
        accountRef.current = acc.profile;
        setAccount(acc.profile);
      }
      // Builds are stored in today's format, completed from the account they were exported with.
      const ctx = imp.accountText ? (readAccount(imp.accountText).migratedFromV1 ?? v1) : v1;
      for (const b of imp.builds) {
        const r = readBuild(b.text, { v1Profile: ctx, data: dataRef.current }, `"${b.name}"`);
        const a = adopt(r.layout, `"${b.name}"`);
        notes.push(...r.notes, ...a.notes);
        await store.writeBuild(b.name, writeBuild(a.layout));
      }
      // Item editor edits (exported from the hosted site): kept in the browser; a local project keeps them in data/.
      for (const e of imp.edits) {
        if (store.writeEdits) await store.writeEdits(e.category, e.text);
        else notes.push({ level: 'warning', message: `Item edits for ${e.category} weren't applied: in the local project, enter them in data/${e.category}.yaml (or with the item editor) to use them.` });
      }
      if (imp.edits.length && store.writeEdits) await refresh();
      setBuilds(await store.listBuilds());
      showNotes(`Imported ${imp.file}`, notes);
      say(`Imported ${imp.replaceAccount && imp.accountText ? 'your account and ' : ''}${imp.builds.length} build${imp.builds.length === 1 ? '' : 's'} from ${imp.file}.`);
      if (layoutName && imp.builds.some((b) => b.name === layoutName) && !layoutDirty) void openLayout(layoutName);
    } catch (e) {
      say(`Import stopped: ${(e as Error).message}`, true);
    }
  };
  return { importing, setImporting, askExport, setAskExport, doExportAccount, doPickAccountFile, doImportAccount };
}
export type AccountFiles = ReturnType<typeof useAccountFiles>;
