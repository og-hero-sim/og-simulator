/** The other half of the Mimic levels of arena-class-coins.test.ts. */
import { describe } from 'vitest';
import { coinsWithMimic } from '../class-coins';

describe('suggested coins', () => {
  coinsWithMimic([3, 4, 5]);
});
