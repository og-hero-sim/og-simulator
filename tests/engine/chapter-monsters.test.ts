import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadGameData } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';

const entry = `
- id: ch066_w01
  chapter: 66
  wave: 1
  name: Young Frostfang
  hp: 45.84M
  power: 5.14M
  bag:
    - { item: Snowball, cells: [D2] }
  custom_items:
    - { name: Snowball, damage: 85.4K, cooldown: 1.7, accuracy: 85, tags: [weapon] }
  code: Mabcdefgh
  source: discord_submission
  submission: 1
  verified: false
`;

describe('data/chapter_monsters.yaml (filled by the Discord bot)', () => {
  it('loads without warnings, one entry per chapter-wave', () => {
    // The bot's data PRs fill this file, so it can hold any number of monsters.
    const r = loadGameDataFromDir('data');
    expect(r.issues.filter((i) => i.file === 'chapter_monsters.yaml')).toEqual([]);
    const keys = r.data.chapter_monsters.map((m) => `${m.chapter}-${m.wave}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('loads entries and refuses bad ones', () => {
    const header = readFileSync('data/chapter_monsters.yaml', 'utf8').split(/^(?=- )/m)[0]!;
    const ok = loadGameData([{ path: 'chapter_monsters.yaml', text: header + entry }]);
    expect(ok.data.chapter_monsters.map((m) => m.id)).toEqual(['ch066_w01']);
    const bad = loadGameData([{ path: 'chapter_monsters.yaml', text: header + entry.replace('[D2]', '[G9]') + entry }]);
    expect(bad.issues.filter((i) => i.level === 'error').length).toBeGreaterThan(0);
    const dup = loadGameData([{ path: 'chapter_monsters.yaml', text: header + entry + entry }]);
    expect(dup.issues.map((i) => i.message)).toContain('Duplicate id.');
  });
});
