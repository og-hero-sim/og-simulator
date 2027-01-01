/**
 * Players pick with pictures and chips, never with the browser's own grey dropdown (user, 2026-12-12 and 2026-12-13).
 * The ones still there are counted per file, and a count may only go down.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const ui = join(__dirname, '..', '..', 'src', 'ui');
/** Developer pages: players don't see them. */
const DEVELOPER = ['components/ItemEditor.tsx', 'components/EffectForm.tsx', 'components/EnemyItemEditor.tsx', 'components/MonsterMaker.tsx', 'components/DataPanel.tsx'];
const LEFT: Record<string, number> = { 'app/BagBox.tsx': 1, 'app/SettingsDialog.tsx': 2, 'components/BattleOpponents.tsx': 2, 'components/BattlePanel.tsx': 3, 'components/BattleTab.tsx': 2, 'components/EnemyEditor.tsx': 6, 'components/GearEditor.tsx': 3, 'components/ItemFilters.tsx': 2, 'components/OptimizeSettings.tsx': 1, 'components/PetsEditor.tsx': 1, 'components/PicSelect.tsx': 1, 'components/ProfileEditor.tsx': 5, 'components/SkinsEditor.tsx': 1 };

it('no new browser dropdowns on player pages', () => {
  const now: Record<string, number> = {};
  for (const f of readdirSync(ui, { recursive: true, encoding: 'utf8' })) {
    const file = f.replaceAll('\\', '/');
    if (!file.endsWith('.tsx') || DEVELOPER.includes(file)) continue;
    const n = readFileSync(join(ui, file), 'utf8').match(/<select\b/g)?.length ?? 0;
    if (n) now[file] = n;
  }
  expect(now, 'More than listed: use SlotHost + PicGrid or Chips (components/SlotPopout.tsx) instead of <select>. Fewer: lower the number in this test.').toEqual(LEFT);
});
