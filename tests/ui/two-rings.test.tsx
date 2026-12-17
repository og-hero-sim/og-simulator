// @vitest-environment jsdom
/** Two identical rings/gloves are two separate pieces of gear. */
import { join } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema } from '../../src/engine/model';
import { validateLoadout } from '../../src/engine/validate';
import { GearEditor } from '../../src/ui/components/SetupEditors';
import { missingGear } from '../../src/ui/state/bagEdit';

afterEach(cleanup);

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const profile = loadProfile(
  {
    path: 'p.yaml',
    text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }
gear:
  rings: [{ id: natures_ring, rarity: epic, tier: 0 }, { id: natures_ring, rarity: rare, tier: 0 }]
heroes: [{ id: kai, stars: 0 }]
active_hero: kai
`,
  },
  data,
).profile!;
const layout = (n: number) =>
  LayoutSchema.parse({ placements: Array.from({ length: n }, (_, i) => ({ item: 'natures_ring', x: i * 2, y: 0, rotation: 0 })) });
const panel = (n: number) => render(<GearEditor data={data} profile={profile} update={vi.fn()} loadout={buildLoadout(data, profile, layout(n))} />);

describe('two identical rings', () => {
  it('one placed: just the second is missing (Place all is in the Bag box, a check says so; no note in the Gear box)', () => {
    panel(1);
    expect(screen.queryByText(/not in the bag/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Place/ })).toBeNull();
    const lo = buildLoadout(data, profile, layout(1));
    expect(missingGear(lo)).toEqual(['natures_ring']);
    expect(validateLoadout(lo).filter((i) => i.code === 'gear_not_placed').map((i) => i.ref)).toEqual(['natures_ring']);
    // A copy in the storage box counts as kept.
    expect(missingGear(lo, ['natures_ring'])).toEqual([]);
  });

  it('both placed: both in the bag, each with its own rarity, no gear issues', () => {
    panel(2);
    expect(missingGear(buildLoadout(data, profile, layout(2)))).toEqual([]);
    const lo = buildLoadout(data, profile, layout(2));
    const rings = [...lo.entries.values()].filter((e) => e.kind === 'gear');
    expect(rings.map((e) => e.gearRarity)).toEqual(['epic', 'rare']);
    const codes = validateLoadout(lo).map((i) => i.code);
    expect(codes).not.toContain('gear_not_equipped');
    expect(codes).not.toContain('gear_not_placed');
  });
});
