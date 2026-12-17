// @vitest-environment jsdom
/** Screenshot import is also offered in the build Import window (user, 2026-12-12: "it should be in the import"). */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImportCodeDialog } from '../../src/ui/components/CodeDialogs';

afterEach(cleanup);

describe('Import window: from a screenshot', () => {
  it('has a button that opens the screenshot import', () => {
    const onScreenshot = vi.fn();
    render(<ImportCodeDialog title="Import a build code" allowAccount={false} onImport={vi.fn()} onClose={vi.fn()} onScreenshot={onScreenshot} />);
    fireEvent.click(screen.getByRole('button', { name: /From a screenshot/ }));
    expect(onScreenshot).toHaveBeenCalledWith(null);
  });

  it('a picture pasted into the code box goes to the screenshot import', () => {
    const onScreenshot = vi.fn();
    render(<ImportCodeDialog title="Import a build code" allowAccount={false} onImport={vi.fn()} onClose={vi.fn()} onScreenshot={onScreenshot} />);
    const file = new File(['x'], 'bag.png', { type: 'image/png' });
    fireEvent.paste(screen.getByLabelText('Paste a build code'), { clipboardData: { items: [], files: [file] } });
    expect(onScreenshot).toHaveBeenCalledWith(file);
  });

  it('is left out where it has nowhere to go', () => {
    render(<ImportCodeDialog title="Import a build code" allowAccount={false} onImport={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /From a screenshot/ })).toBeNull();
  });
});
