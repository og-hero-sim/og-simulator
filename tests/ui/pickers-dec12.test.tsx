// @vitest-environment jsdom
/** Pickers with pictures for heroes, pets and gear, and the Export account confirmation (user, 2026-12-12). */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readDataDir } from '../../src/engine/loader-node';
import { PicSelect } from '../../src/ui/components/PicSelect';

const ROOT = join(__dirname, '..', '..');
vi.mock('../../src/ui/api', () => ({
  fetchSnapshot: vi.fn(async () => ({ data: readDataDir(join(ROOT, 'data')), profile: null, layouts: [] })),
  downloadText: vi.fn(),
  saveManualEntry: vi.fn(),
  deleteManualEntry: vi.fn(),
}));
const downloadBytes = vi.fn();
vi.mock('../../src/ui/state/accountArchive', async (orig) => ({ ...(await orig<typeof import('../../src/ui/state/accountArchive')>()), downloadBytes: (...a: unknown[]) => downloadBytes(...a) }));
import { App } from '../../src/ui/App';
import { browserStore, lastBuild } from '../../src/ui/saves';

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  downloadBytes.mockClear();
});

describe('PicSelect', () => {
  const options = [
    { value: 'a', label: 'Alpha', src: 'a.png', color: 'red', group: 'Mythic', tag: 'shop only' },
    { value: 'b', label: 'Beta', group: 'Mythic' },
    { value: 'c', label: 'Gamma', group: 'Epic', disabled: true },
  ];
  it('shows the pick with its picture; the list has pictures, groups, tags; disabled rows do nothing', () => {
    const onChange = vi.fn();
    const { container } = render(<PicSelect label="Pet 1" value="a" options={options} onChange={onChange} />);
    const button = container.querySelector('.ps-button')!;
    expect(button.textContent).toMatch(/Alpha/);
    expect(button.querySelector('img')!.getAttribute('src')).toBe('a.png');
    fireEvent.click(button);
    const list = screen.getByRole('listbox', { name: 'Pet 1 choices' });
    expect([...list.querySelectorAll('.ps-group')].map((g) => g.textContent)).toEqual(['Mythic', 'Epic']);
    fireEvent.click(within(list).getByText('Gamma'));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(within(list).getByText('Beta'));
    expect(onChange).toHaveBeenCalledWith('b');
    expect(screen.queryByRole('listbox')).toBeNull();
  });
  it('keyboard: open, move, pick, and Escape closes', () => {
    const onChange = vi.fn();
    const { container } = render(<PicSelect label="Pet 1" value="a" options={options} onChange={onChange} />);
    const button = container.querySelector('.ps-button')!;
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    fireEvent.keyDown(button, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('b');
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

async function start() {
  const store = browserStore(localStorage);
  await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }]\nowned_pets: [{ id: geezer, stars: 4 }]\n');
  await store.writeBuild('bows', 'version: 4\nhero: erwen\npets: [{ id: geezer, stars: 4, active: true }]\nplacements: [{ id: b1, item: hunters_bow, x: 0, y: 0 }]\n');
  lastBuild.set('bows');
  render(<App store={store} />);
  await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
}

describe('Build tab pickers and Export account', () => {
  it('hero, pet and gear pickers show pictures and rarity colours', async () => {
    await start();
    const hero = screen.getByLabelText('Hero for this build').closest('.pic-select')!;
    expect(hero.querySelector('.ps-button img')).toBeTruthy();
    // Pets are slots only (user, 2026-12-13): a pet's slot opens its picker.
    // A slot opens the picture picker (user, 2026-12-13), pets grouped by rarity, each with its picture and rarity colour.
    fireEvent.click(screen.getByRole('listitem', { name: /^Pet 1:/ }));
    const geezer = screen.getByRole('option', { name: 'Geezer' });
    expect(geezer.querySelector('img')).toBeTruthy();
    expect(geezer.getAttribute('style')).toMatch(/--rc/);
    expect(geezer.getAttribute('title')).toMatch(/shop only/);
    fireEvent.keyDown(window, { key: 'Escape' });
    const weapon = screen.getByLabelText('weapon 1').closest('.pic-select')!;
    fireEvent.click(weapon.querySelector('.ps-button')!);
    expect(within(screen.getByRole('listbox', { name: 'weapon 1 choices' })).getByText('Spiral Spear').closest('.ps-option')!.querySelector('img')).toBeTruthy();
  }, 30000);

  it('Export account asks first and says it downloads a .zip', async () => {
    await start();
    fireEvent.click(screen.getByRole('button', { name: 'Export account' }));
    const dialog = screen.getByRole('dialog', { name: 'Export your account?' });
    expect(dialog.textContent).toMatch(/downloads one \.zip file/);
    expect(downloadBytes).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Download .zip' }));
    await waitFor(() => expect(downloadBytes).toHaveBeenCalledTimes(1));
  }, 30000);
});

describe('rarity picker colours (user, 2026-12-12: picking Rare turned every option blue)', () => {
  it('each option keeps its own colour, whichever is chosen', () => {
    const opts = ['common', 'rare', 'legendary'].map((r) => ({ value: r, label: r, color: `var(--r-${r})` }));
    render(<PicSelect label="Blessing rarity" className="rarity-pick" value="rare" picSize={0} options={opts} onChange={vi.fn()} />);
    fireEvent.click(screen.getByTitle('Blessing rarity'));
    const names = [...within(screen.getByRole('listbox', { name: 'Blessing rarity choices' })).getAllByRole('option')].map((o) => o.querySelector<HTMLElement>('.ps-name')!.style.getPropertyValue('--oc'));
    expect(names).toEqual(['var(--r-common)', 'var(--r-rare)', 'var(--r-legendary)']);
  });
});
