import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const UI = join(import.meta.dirname, '..', 'src', 'ui');

/** The site's whole stylesheet as the browser gets it: the files styles.css lists, in its order. */
export const stylesheet = readFileSync(join(UI, 'styles.css'), 'utf8').replace(/^@import '(.+)';$/gm, (_, file: string) => readFileSync(join(UI, file), 'utf8'));
