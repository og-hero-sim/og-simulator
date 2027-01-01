// @vitest-environment jsdom
/** The window that takes a hero's blessings from a screenshot (Discord suggestion, 2026-12-24). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import jpeg from 'jpeg-js';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import type { Profile } from '../../src/engine/model';
import { BlessingsEditor } from '../../src/ui/components/BlessingsEditor';

let file = 'raven';
vi.mock('../../src/ui/screenshotImport', async (original) => ({
  ...(await original<object>()),
  decodePicture: async () => {
    const d = jpeg.decode(readFileSync(join(__dirname, '..', 'fixtures', 'screenshots', 'blessings', `${file}.jpg`)), { useTArray: true });
    return { img: { width: d.width, height: d.height, data: new Uint8ClampedArray(d.data) }, url: 'blob:x' };
  },
}));
URL.revokeObjectURL = () => {};
afterEach(cleanup);

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
let now: Profile;
function Editor({ heroes, popout }: { heroes: string; popout: boolean }) {
  const [p, setP] = useState(() => loadProfile({ path: 'p.yaml', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [${heroes}]\n` }, data).profile!);
  now = p;
  const update = (fn: (p: Profile) => void) =>
    setP((old) => {
      const next = structuredClone(old);
      fn(next);
      return next;
    });
  return <BlessingsEditor hero={data.heroes.get('raven')!} owned={p.heroes[0]!} profile={p} data={data} update={update} popout={popout} open />;
}
const RAVEN = '{ id: raven, stars: 3, blessings: { level: 7, equipped: [{ id: hp, rarity: common, value: 1 }] } }';
async function pick(name: string) {
  file = name;
  fireEvent.click(screen.getByRole('button', { name: 'From screenshot' }));
  fireEvent.change(screen.getByLabelText('Screenshot file'), { target: { files: [new File(['x'], 'shot.jpg', { type: 'image/jpeg' })] } });
}
const blessings = (hero: string) => now.heroes.find((h) => h.id === hero)?.blessings?.equipped.map((b) => `${b.id} ${b.rarity} ${b.value}`);

describe('blessings from a screenshot', () => {
  it("replaces the hero's blessings with the five read", async () => {
    render(<Editor heroes={RAVEN} popout={false} />);
    await pick('raven');
    fireEvent.click(await screen.findByRole('button', { name: "Set Raven's 5 blessings" }));
    expect(blessings('raven')).toEqual(['poison_dmg uncommon 3.74', 'all_dmg rare 4.27', 'raven_evasion mythic 15', 'spike_dmg uncommon 3.34', 'item_haste uncommon 2.51']);
    expect(now.heroes[0]!.blessings!.level).toBe(7);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it("another hero's screenshot goes to that hero, once owned", async () => {
    render(<Editor heroes={`${RAVEN}, { id: lua, stars: 2 }`} popout={false} />);
    await pick('lua');
    expect((await screen.findByRole('status')).textContent).toMatch(/This is Lua's screen/);
    fireEvent.click(screen.getByRole('button', { name: "Set Lua's 5 blessings" }));
    expect(blessings('raven')).toEqual(['hp common 1']);
    expect(blessings('lua')).toHaveLength(5);
    await pick('rose');
    const set = await screen.findByRole('button', { name: "Set Rose's 5 blessings" });
    expect((set as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toMatch(/tick that you own Rose/);
  });

  it('says so when there are no blessings in the picture, and Escape only closes this window', async () => {
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    render(<Editor heroes={RAVEN} popout={false} />);
    await pick('kai-empty');
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toMatch(/No blessings found/));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(behind).not.toHaveBeenCalled();
    window.removeEventListener('keydown', behind);
  });

  it("is in the Build page's blessing box too", async () => {
    render(<Editor heroes={RAVEN} popout />);
    fireEvent.click(screen.getByRole('button', { name: 'Blessings' }));
    await pick('raven');
    fireEvent.click(await screen.findByRole('button', { name: "Set Raven's 5 blessings" }));
    expect(blessings('raven')).toHaveLength(5);
  });
});
