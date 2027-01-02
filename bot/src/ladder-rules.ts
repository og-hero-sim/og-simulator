/** Fingerprints of what decides a fight, and of what decides a build's price: when one changes, the ladder does that work again. */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGINE = fileURLToPath(new URL('../../src/engine', import.meta.url));
/** Never part of a fight: saves, pictures, searching, puzzles' scores and texts. Anything not named here counts, so a new file can't be missed. */
const NOT_FIGHTS = /^(optimizer|saves|screenshot|workers)\/|^(optimize|userEdits|economy)\.ts$|^placement\/(?!score\.ts)|^arena\/(?!(league|account)\.ts)/;
const NOT_FIGHT_DATA = /^(arena_builds|strong_builds|real_builds|placement_table|chapter_monsters|enemies|training)\.yaml$/;
const PRICES = /^(economy\.ts|combat\/spawns\.ts|arena\/(league|account|realism|sacrifice|shop-run)\.ts)$/;
const PRICE_DATA = /^(items|skins|pets|heroes|config|arena_leagues)\.yaml$/;

function files(dir: string, ext: string): { name: string; path: string }[] {
  return (readdirSync(dir, { recursive: true, withFileTypes: true }))
    .filter((f) => f.isFile() && f.name.endsWith(ext))
    .map((f) => join(f.parentPath, f.name))
    .map((path) => ({ path, name: relative(dir, path).split(sep).join('/') }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

export function ladderRules(dataDir: string, engineDir = ENGINE): { fights: string; prices: string } {
  const [engine, data] = [files(engineDir, '.ts'), files(dataDir, '.yaml').filter((f) => !f.name.includes('/'))];
  const hash = (list: typeof engine) => {
    const h = createHash('sha256');
    for (const f of list) h.update(f.name).update('\0').update(readFileSync(f.path)).update('\0');
    return h.digest('hex').slice(0, 16);
  };
  return {
    fights: hash([...engine.filter((f) => !NOT_FIGHTS.test(f.name)), ...data.filter((f) => !NOT_FIGHT_DATA.test(f.name))]),
    prices: hash([...engine.filter((f) => PRICES.test(f.name)), ...data.filter((f) => PRICE_DATA.test(f.name))]),
  };
}
