// @vitest-environment jsdom
/** A new player's first hero on the Profile page shows no error, whoever the example build plays (2027-01-02). */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { readDataDir } from '../../src/engine/loader-node';
import { App } from '../../src/ui/App';
import { browserStore } from '../../src/ui/saves';
import { seedStarter } from '../../src/ui/starter';
import { goTo } from './nav';

const onDisk = readDataDir(join(__dirname, '..', '..', 'data'));
beforeEach(() => localStorage.clear());
afterEach(cleanup);

it("doesn't call the example build's hero an error", async () => {
  const store = browserStore(localStorage, async () => onDisk);
  await seedStarter(store, localStorage);
  render(<App store={store} />);
  await screen.findByRole('region', { name: 'Items' }, { timeout: 15000 });
  await goTo('Profile');
  const stars = (await screen.findAllByLabelText('Rose stars'))[0] as HTMLSelectElement;
  fireEvent.change(stars, { target: { value: '5' } });
  expect((screen.getAllByLabelText('Rose stars')[0] as HTMLSelectElement).value).toBe('5');
  expect(screen.queryByText(/is not among the heroes/)).toBeNull();
}, 40000);
