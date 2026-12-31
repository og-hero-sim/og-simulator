// @vitest-environment jsdom
/** The fan kit's required credit line (2026-12-12): shown in the site footer, with the fan-made note. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { SiteFooter } from '../../src/ui/components/SiteFooter';

afterEach(cleanup);

describe('site footer', () => {
  it('shows the © 5minlab credit and says the tool is fan-made', () => {
    render(<SiteFooter />);
    const footer = screen.getByRole('contentinfo');
    expect(footer.textContent).toContain('© 5minlab Corp. All rights reserved.');
    expect(footer.textContent).toMatch(/fan-made/i);
  });
});
