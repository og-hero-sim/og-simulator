// @vitest-environment jsdom
/** The page when the game data can't be loaded: it says so, instead of going blank. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../../src/ui/App';
import { browserStore } from '../../src/ui/saves';

afterEach(cleanup);

describe('game data that fails to load', () => {
  it('shows the message and the reason', async () => {
    const store = { ...browserStore(localStorage), readData: () => Promise.reject(new Error('the network is down')) };
    render(<App store={store} />);
    expect(await screen.findByRole('heading', { name: "Couldn't load the game data" })).toBeTruthy();
    expect(screen.getByText('the network is down')).toBeTruthy();
  });
});
