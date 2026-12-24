/** A real browser for the UI check: the one this machine already has. Nothing is downloaded. */
import { existsSync } from 'node:fs';
import { type Browser, chromium } from 'playwright-core';

/** Cloud containers ship Chromium here. */
const BUNDLED = '/opt/pw-browsers/chromium';

/** Chromium in a cloud container, else the installed Chrome or Edge (GitHub's machines have Chrome). Null: no browser. */
export async function openBrowser(): Promise<Browser | null> {
  const tries = [...(existsSync(BUNDLED) ? [{ executablePath: BUNDLED }] : []), { channel: 'chrome' }, { channel: 'msedge' }];
  for (const t of tries) {
    try {
      return await chromium.launch(t);
    } catch {
      /* not installed: try the next */
    }
  }
  return null;
}
