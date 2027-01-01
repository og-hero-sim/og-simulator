// @vitest-environment jsdom
/** Icons from the wiki's Stats and Effects page, used wherever we can (user, 2026-12-12). */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { MonsterSummary } from '../../src/ui/components/MonsterSummary';
import { IconText, KEYWORD_ICONS } from '../../src/ui/keywordIcons';

const ROOT = join(__dirname, '../..');
const data = loadGameDataFromDir(join(ROOT, 'data')).data;

describe('wiki stat and effect icons', () => {
  it('all 80 pictures are saved, and every keyword has one', () => {
    const files = readdirSync(join(ROOT, 'data/images/stats'));
    expect(files.length).toBe(80);
    for (const [, f] of KEYWORD_ICONS) expect(existsSync(join(ROOT, `data/images/stats/${f}.png`)), f).toBe(true);
  });

  it('effect text gets an icon before each keyword, text unchanged', () => {
    const { container } = render(<p><IconText text="On Hit: inflict 3 Burn and gain 2 Block. Crit Rate +5%." /></p>);
    expect(container.textContent).toBe('On Hit: inflict 3 Burn and gain 2 Block. Crit Rate +5%.');
    expect(container.querySelectorAll('img.kw-icon').length).toBe(3);
    const { container: plain } = render(<p><IconText text="Burned blocks" /></p>);
    expect(plain.querySelectorAll('img').length).toBe(0); // whole words only
  });

  it('enemy traits name their icon, and it exists', () => {
    const withIcon = [...data.enemy_traits.values()].filter((t) => t.icon);
    expect(withIcon.length).toBe(51);
    for (const t of withIcon) expect(existsSync(join(ROOT, 'data', t.icon!)), t.id).toBe(true);
    expect(data.enemy_traits.get('massive_hp')?.icon).toBe('images/stats/massive_hp.png');
  });

  it('trait chips show the icon and the real name', () => {
    const { container } = render(<MonsterSummary data={data} enemy={{ name: 'X', hp: 1, atk: 1, block: 0, attacks: [], traits: ['massive_hp', 'short_time_limit'], boss: false }} />);
    const chips = [...container.querySelectorAll('.chip')].filter((c) => /Massive HP|Short Time Limit/i.test(c.textContent ?? ''));
    expect(chips.map((c) => c.textContent)).toEqual(['Massive HP', 'Short Time Limit']);
    expect(chips[0]!.querySelector('img')).toBeTruthy();
  });
});
