// @vitest-environment jsdom
/** The Discord suggestions of 2 January 2027, 11:40 UTC: the blessing slider, its empty and balanced tiles, the item box's dots, the line round the bag, the sliding sidebar. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import type { Profile } from '../../src/engine/model';
import { BlessingsEditor } from '../../src/ui/components/BlessingsEditor';
import { stylesheet } from '../css';

afterEach(cleanup);

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;

function open(equipped: string, hero = 'kai', popout = true) {
  let now: Profile = loadProfile({ path: 'p', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: ${hero}, stars: 9, blessings: { level: 5, equipped: [${equipped}] } }]\nactive_hero: ${hero}\n` }, data).profile!;
  const view = () => <BlessingsEditor hero={data.heroes.get(hero)!} owned={now.heroes[0]!} data={data} profile={now} popout={popout} open update={(fn) => (fn((now = structuredClone(now))), r.rerender(view()))} />;
  const r = render(view());
  if (popout) fireEvent.click(screen.getByRole('button', { name: 'Blessings' }));
  return () => now.heroes[0]!.blessings!.equipped;
}
const HASTE = '{ id: item_haste, rarity: mythic, value: 12 }';

describe('the blessing slider', () => {
  for (const popout of [true, false])
    it(`goes over what the picked rarity can be and sets the value (${popout ? 'Build page' : 'Profile'})`, () => {
      const now = open(HASTE, 'kai', popout);
      const slider = screen.getByRole('slider', { name: 'Blessing value slider' }) as HTMLInputElement;
      expect([slider.min, slider.max, slider.value]).toEqual(['10', '15', '12']);
      fireEvent.change(slider, { target: { value: '13.4' } });
      expect(now()[0]).toEqual({ id: 'item_haste', rarity: 'mythic', value: 13.4 });
      // 10 is also the best Legendary: the slider never changes the rarity.
      fireEvent.change(slider, { target: { value: '10' } });
      expect(now()[0]).toEqual({ id: 'item_haste', rarity: 'mythic', value: 10 });
    });

  it('is not there for a blessing with one value, which keeps the text of the skill it changes', () => {
    open('{ id: kai_sword_master, rarity: mythic, value: 2 }');
    expect(screen.queryByRole('slider')).toBeNull();
    expect(document.querySelector('.blessing-text')!.textContent).toContain(data.skills.get('sword_master')!.name);
  });
});

it("the picker doesn't say a blessing's name and value twice, and one button takes it off", () => {
  const now = open(HASTE);
  expect(document.querySelector('.blessing-text')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Remove Item Haste' }));
  expect(now()).toEqual([]);
});

it('no blessings: five tiles to fill, in halves of 3 and 2 that go under each other where one line is too narrow', () => {
  open('');
  expect([...document.querySelectorAll('.blessing-half')].map((h) => h.textContent)).toEqual(['+++', '++']);
});

it("the keyboard's line goes round the bag's slots, not round the empty edge beside them", () => {
  expect(stylesheet).toMatch(/\.bag:focus-visible::after \{[^}]*inset: calc\(var\(--cell-size\) - 3px\)/);
  expect(stylesheet).not.toMatch(/\.bag:focus-visible \{/);
});
