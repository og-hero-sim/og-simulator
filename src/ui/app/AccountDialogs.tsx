/** The questions before exporting and importing an account, and the backup offered after the tour. */
import { Dialog } from '../components/Dialog';
import type { SaveStore } from '../saves';
import type { AccountFiles } from './useAccountFiles';
import type { Tutorial } from './useTutorial';

export function ExportDialog({ files: { setAskExport, doExportAccount } }: { files: AccountFiles }) {
  return (
    <Dialog
      title="Export your account?"
      onCancel={() => setAskExport(false)}
      actions={[
        {
          label: 'Download .zip',
          kind: 'primary',
          onClick: () => {
            setAskExport(false);
            void doExportAccount();
          },
        },
      ]}
    >
      <p className="small">
        This downloads one .zip file with your profile (heroes, pets, skins, gear and stats) and every build you've saved. Keep it as a backup, or bring everything to another browser or computer
        with Import account.
      </p>
    </Dialog>
  );
}

export function BackupDialog({ store, setAskBackup, doExportAccount }: { store: SaveStore; setAskBackup: Tutorial['setAskBackup']; doExportAccount: AccountFiles['doExportAccount'] }) {
  return (
    <Dialog
      title="Back up your account?"
      onCancel={() => setAskBackup(false)}
      actions={[
        {
          label: 'Export account',
          kind: 'primary',
          onClick: () => {
            setAskBackup(false);
            void doExportAccount();
          },
        },
      ]}
    >
      <p className="small">
        Your profile is saved in {store.kind === 'browser' ? 'this browser' : 'the project folder'} already. Export account also downloads it (with every saved build) as one file, so you can bring
        it back on another browser or computer with Import account.
      </p>
    </Dialog>
  );
}

export function ImportDialog({ files: { importing, setImporting, doImportAccount }, store, builds }: { files: AccountFiles; store: SaveStore; builds: string[] }) {
  if (!importing) return null;
  return (
    <Dialog
      title={`Import ${importing.file}?`}
      onCancel={() => setImporting(null)}
      actions={[{ label: 'Import', kind: 'primary', disabled: !importing.replaceAccount && importing.builds.length === 0, onClick: () => void doImportAccount(importing) }]}
    >
      {importing.accountText && (
        <label className="check-line">
          <input type="checkbox" checked={importing.replaceAccount} onChange={(e) => setImporting({ ...importing, replaceAccount: e.target.checked })} />
          <span>Replace my account (heroes, stars, skill links, auras) with the one in this file</span>
        </label>
      )}
      {importing.builds.length > 0 ? (
        <>
          <div style={{ marginTop: 8 }}>
            {importing.builds.length} build{importing.builds.length === 1 ? '' : 's'}:
          </div>
          <ul className="small">
            {importing.builds.map((b) => (
              <li key={b.name}>
                {b.name}
                {builds.includes(b.name) && <span className="warn"> (replaces your saved build with this name)</span>}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="small muted" style={{ marginTop: 8 }}>
          No builds in this file.
        </div>
      )}
      {importing.notes.map((n) => (
        <div key={n} className="small muted">
          {n}
        </div>
      ))}
      {importing.edits.length > 0 && (
        <div className="small" style={{ marginTop: 6 }}>
          Item editor changes for: {importing.edits.map((e) => e.category).join(', ')}
          {store.writeEdits ? ' (they replace yours for those kinds)' : <span className="warn"> (not applied in the local project: they live in data/)</span>}
        </div>
      )}
      <div className="small muted">Your other saved builds stay as they are.</div>
    </Dialog>
  );
}
