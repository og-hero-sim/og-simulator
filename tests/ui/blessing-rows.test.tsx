// @vitest-environment jsdom
/** The blessing list in the Profile tab: taking one off leaves the others' boxes as they were. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import type { Profile } from '../../src/engine/model';
import { BlessingsEditor } from '../../src/ui/components/BlessingsEditor';

afterEach(cleanup);

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const EQUIPPED = ['{ id: hp, rarity: common, value: 1 }', '{ id: all_dmg, rarity: rare, value: 4.27 }', '{ id: poison_dmg, rarity: uncommon, value: 3.74 }'];
let now: Profile;
function Editor() {
  const [p, setP] = useState(() => loadProfile({ path: 'p.yaml', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: raven, stars: 3, blessings: { level: 7, equipped: [${EQUIPPED.join(', ')}] } }]\n` }, data).profile!);
  now = p;
  const update = (fn: (p: Profile) => void) =>
    setP((old) => {
      const next = structuredClone(old);
      fn(next);
      return next;
    });
  return <BlessingsEditor hero={data.heroes.get('raven')!} owned={p.heroes[0]!} profile={p} data={data} update={update} open />;
}
const boxes = () => screen.getAllByLabelText('Blessing value') as HTMLInputElement[];

describe('taking a blessing off the list', () => {
  it('with its value box emptied: the next row keeps its number', () => {
    render(<Editor />);
    expect(boxes().map((b) => b.value)).toEqual(['1', '4.27', '3.74']);
    fireEvent.change(boxes()[0]!, { target: { value: '' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove blessing' })[0]!);
    expect(boxes().map((b) => b.value)).toEqual(['4.27', '3.74']);
    // Nothing extra is saved.
    expect(now.heroes[0]!.blessings!.equipped).toEqual([
      { id: 'all_dmg', rarity: 'rare', value: 4.27 },
      { id: 'poison_dmg', rarity: 'uncommon', value: 3.74 },
    ]);
  });
});
