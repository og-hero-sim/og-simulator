// @vitest-environment jsdom
/** "[dot] Weapon" shows the bag's yellow dot and the word in yellow, everywhere (user, 2026-12-13). */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { IconText, plainDots } from '../../src/ui/keywordIcons';

afterEach(cleanup);

describe('dot words', () => {
  it('turns "[dot] X" into a dot and a yellow word, keeping keyword icons', () => {
    const { container } = render(<p><IconText text="On [dot] Item Inflicting Burn: Activate [dot] Spell." /></p>);
    const words = [...container.querySelectorAll('.kw-dot-word')];
    expect(words.map((w) => w.textContent)).toEqual(['Item', 'Spell']);
    expect(words.every((w) => w.querySelector('.kw-dot'))).toBe(true);
    expect(container.textContent).toBe('On Item Inflicting Burn: Activate Spell.');
    expect(container.querySelector('img.kw-icon')).toBeTruthy();
    expect(container.textContent).not.toContain('[dot]');
  });

  it('tooltips get a dot character', () => {
    expect(plainDots('Increase [dot] Weapon Haste')).toBe('Increase ● Weapon Haste');
  });

  it('the dot is the bag dot: same yellow, no colour setting', async () => {
    const css = (await import('node:fs')).readFileSync('src/ui/styles.css', 'utf8');
    expect(css).toMatch(/\.dot\.touches \{ background: #facc15; border: 2px solid #854d0e; \}/);
    expect(css).toMatch(/\.kw-dot \{[^}]*background: #facc15; border: 2px solid #854d0e;/);
  });
});
