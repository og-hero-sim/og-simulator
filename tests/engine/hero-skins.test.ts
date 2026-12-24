/** Equipped skins are each hero's, saved in the account (user, 2026-12-13: "Per hero (like the game)"). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applySetup, setupFromProfile, withHeroSkins } from '../../src/engine/layoutSetup';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { LayoutSchema } from '../../src/engine/model';
import { adoptLegacy, readAccount, writeAccount } from '../../src/engine/saves';
import { accountToProfile, profileToAccount } from '../../src/engine/saves/files';

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const account = () =>
  accountToProfile(profileToAccount(loadProfile({ path: 'p.yaml', text: 'basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: raven, stars: 8 }, { id: rose, stars: 3 }]\n' }, data).profile!));
const skins = [...data.skins.values()].filter((s) => !s.enemy_only).map((s) => s.id);
const build = (hero: string, equipped: string[]) => LayoutSchema.parse({ hero, setup: { hero: { id: hero, stars: 0 }, equipped_skins: equipped }, placements: [] });

describe('per-hero equipped skins', () => {
  it('editing skins saves them on the active hero; every build with that hero then wears them, other heroes keep theirs', () => {
    const acc = account();
    const p = applySetup(acc, build('raven', []).setup);
    const edited = withHeroSkins({ ...p, equipped_skins: [skins[0]!] });
    const saved = accountToProfile(profileToAccount(edited));
    expect(saved.heroes.find((h) => h.id === 'raven')!.equipped_skins).toEqual([skins[0]]);
    // Another Raven build that saved other skins wears Raven's.
    expect(applySetup(saved, build('raven', [skins[1]!]).setup).equipped_skins).toEqual([skins[0]]);
    // Rose has none saved yet: her build's own count.
    expect(applySetup(saved, build('rose', [skins[1]!]).setup).equipped_skins).toEqual([skins[1]]);
    // An empty choice is kept too (not the build's).
    const none = accountToProfile(profileToAccount(withHeroSkins({ ...applySetup(saved, build('raven', []).setup), equipped_skins: [] })));
    expect(applySetup(none, build('raven', [skins[1]!]).setup).equipped_skins).toEqual([]);
  });

  it("an older build's skins move into its hero once, and the account file keeps them", () => {
    const acc = account();
    const a = adoptLegacy(acc, build('raven', [skins[2]!]), 'b');
    expect(a.changed).toBe(true);
    expect(a.account.heroes.find((h) => h.id === 'raven')!.equipped_skins).toEqual([skins[2]]);
    // Once only: a second build with other skins doesn't replace them.
    const again = adoptLegacy(a.account, build('raven', [skins[1]!]), 'c');
    expect(again.changed).toBe(false);
    const read = readAccount(writeAccount(a.account, null)).profile;
    expect(read.heroes.find((h) => h.id === 'raven')!.equipped_skins).toEqual([skins[2]]);
    // Builds still write their skins (older app versions read them).
    expect(setupFromProfile(applySetup(read, build('raven', []).setup)).equipped_skins).toEqual([skins[2]]);
  });
});
