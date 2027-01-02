// @vitest-environment jsdom
/** A blessing's rarity and its value follow each other (Discord suggestion, 2027-01-02), in the Profile's list and in the Build page's box. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import type { Profile } from '../../src/engine/model';
import { BlessingsEditor } from '../../src/ui/components/BlessingsEditor';

afterEach(cleanup);

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
let now: Profile;
function Editor({ popout, equipped }: { popout: boolean; equipped: string }) {
  const [p, setP] = useState(() => loadProfile({ path: 'p.yaml', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: meow_mage, stars: 3, blessings: { level: 7, equipped: [${equipped}] } }]\n` }, data).profile!);
  now = p;
  const update = (fn: (p: Profile) => void) =>
    setP((old) => {
      const next = structuredClone(old);
      fn(next);
      return next;
    });
  return <BlessingsEditor hero={data.heroes.get('meow_mage')!} owned={p.heroes[0]!} profile={p} data={data} update={update} open popout={popout} />;
}
const HASTE = '{ id: item_haste, rarity: legendary, value: 8 }';
const blessing = () => now.heroes[0]!.blessings!.equipped[0]!;
/** Types a number the way a player does, one key at a time. */
const type = (text: string) => {
  const box = screen.getByLabelText('Blessing value');
  fireEvent.focus(box);
  for (let i = 0; i <= text.length; i++) fireEvent.change(box, { target: { value: text.slice(0, i) } });
  fireEvent.blur(box);
};
const rarity = (popout: boolean, name: string) => {
  if (popout) return fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Blessing rarity' })).getByText(name));
  fireEvent.click(screen.getByRole('button', { name: /Legendary|Mythic|Rare|Epic/ }));
  fireEvent.click(screen.getByRole('option', { name }));
};

describe.each([['the list in the Profile', false], ["the Build page's box", true]])('%s', (_, popout) => {
  const open = (equipped = HASTE) => {
    render(<Editor popout={popout} equipped={equipped} />);
    if (popout) fireEvent.click(screen.getByRole('button', { name: 'Blessings' }));
  };
  it('picking a rarity fills in the middle of its range', () => {
    open();
    rarity(popout, 'Mythic');
    expect(blessing()).toMatchObject({ rarity: 'mythic', value: 12.5 });
    rarity(popout, 'Rare');
    expect(blessing()).toMatchObject({ rarity: 'rare', value: 4 });
  });
  it.each([
    ['1', 'common'],
    ['2.5', 'uncommon'],
    ['6', 'epic'],
    ['14', 'mythic'],
    // More than it can be: the highest, and the box warns about the value as before.
    ['40', 'mythic'],
    // The number two rarities share: the one it was, else the higher one.
    ['10', 'legendary'],
    ['5', 'epic'],
  ])('typing %s makes it %s', (text, is) => {
    open();
    type(text);
    expect(blessing()).toMatchObject({ rarity: is, value: Number(text) });
  });
  it('a Mythic one typed down to 10 stays Mythic', () => {
    open(HASTE.replace('legendary', 'mythic'));
    type('10');
    expect(blessing()).toMatchObject({ rarity: 'mythic', value: 10 });
  });
});
