/** The screenshot import window, and putting what it read in the build. */
import type { Profile } from '../../engine/model';
import { ScreenshotImport } from '../components/ScreenshotImport';
import { petCost, petPoints } from '../components/SetupEditors';
import { equipFromScreenshot, importedBag, petsFromScreenshot } from '../state/layoutOps';
import type { ShownBuild } from './shownBuild';
import type { BuildEdit } from './useBuildEdit';
import type { Messages } from './useMessages';
import type { ScreenshotImportState } from './useScreenshotImport';

interface Props {
  screenshot: ScreenshotImportState;
  build: ShownBuild;
  editBag: BuildEdit['editBag'];
  updateBag: (fn: (p: Profile) => void) => void;
  setSelected: (id: string | null) => void;
  setPinned: (key: string | null) => void;
  setMessage: Messages['setMessage'];
}

export function ScreenshotWindow({ screenshot: { shotImport, setShotImport, setUnsureRarity }, build: { data, bagProfile, editingEnemy, partnerId }, editBag, updateBag, setSelected, setPinned, setMessage }: Props) {
  if (!shotImport) return null;
  return (
    <ScreenshotImport
      data={data}
      initial={shotImport.blob}
      target={editingEnemy ? "the enemy's bag" : 'your bag'}
      onCancel={() => setShotImport(false)}
      onImport={(items, cols, seenPets) => {
        setShotImport(false);
        editBag((l) => importedBag(l, items, cols));
        let flagged: string[] = [];
        let raisedPets: string[] = [];
        if (bagProfile) {
          const eq = equipFromScreenshot(bagProfile.gear, items.map((r) => r.itemId), (id) => data.gear.get(id)?.slot);
          flagged = eq.unconfirmed;
          // Its pets too, when the picture shows them.
          const got = seenPets.length ? petsFromScreenshot(bagProfile, seenPets, (id, stars) => petCost(data, id, stars), petPoints(data, bagProfile, !!partnerId).max) : null;
          raisedPets = got?.raised.map((id) => data.pets.get(id)?.name ?? id) ?? [];
          const pets = got?.pets ?? bagProfile.pets;
          if (JSON.stringify([eq.gear, pets]) !== JSON.stringify([bagProfile.gear, bagProfile.pets])) updateBag((p) => void Object.assign(p, { gear: eq.gear, pets }));
        }
        setUnsureRarity(new Set(flagged));
        setSelected(null);
        setPinned(null);
        const unsure = items.filter((r) => !r.confident).length;
        setMessage({
          text: `${items.length} item(s)${seenPets.length ? ` and ${seenPets.length} pet(s)` : ''} put in the build from the screenshot${unsure ? `; ${unsure} marked to check` : ''}.${flagged.length ? ` Gear equipped: check the rarity of ${flagged.length} piece(s) in the Gear box.` : ''}${raisedPets.length ? ` ${raisedPets.join(', ')}: raised to the fewest stars it can have there.` : ''} Ctrl+Z undoes it.`,
        });
      }}
    />
  );
}
