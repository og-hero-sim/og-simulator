/** What the tests of the arena puzzle's page share (arena-page.test.tsx, arena-page-refine.test.tsx): its data and the buttons. */
import { join } from 'node:path';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect } from 'vitest';
import { loadGameDataFromDir, readDataDir } from '../../src/engine/loader-node';
import { enginePool } from '../../src/ui/workers/pool';

export const { data: all } = loadGameDataFromDir(join(__dirname, '../../data'));
enginePool().setData(readDataDir(join(__dirname, '../../data')));
/** Three builds per league and a few fights are enough here. Without the skins whose items come and go with the bag. */
export const fewFights = (target_fights: number, other_fights: number) => ({ ...all.arena!, rules: { ...all.arena!.rules, target_fights, other_fights } });
export const data = { ...all, arena: fewFights(40, 10), arena_builds: ['master', 'diamond', 'platinum'].flatMap((l) => all.arena_builds.filter((b) => b.league === l).slice(0, 3)).map((b) => ({ ...b, skins: b.skins?.filter((s) => !all.skins.get(s)!.spawns.length) })) };
export const SEED = 'arena-diamond-2026-12-31';

export const score = () => screen.getByLabelText('My score').textContent!;
export const checkButton = () => screen.getByRole('button', { name: /^Check/ }) as HTMLButtonElement;
/** Presses Check and waits for the score. */
export const scored = () => {
  fireEvent.click(checkButton());
  return waitFor(() => expect(score()).toMatch(/^\d+\.\d$/), { timeout: 25000 });
};
export const copyButton = () => screen.getByRole('button', { name: /Copy my best/ }) as HTMLButtonElement;
