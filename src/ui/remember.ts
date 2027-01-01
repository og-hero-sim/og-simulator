/**
 * What this browser remembers between visits (boxes folded, filters, views …): a convenience only, so where the
 * storage is blocked or full the site works on without it. The player's builds and account are saved by saves.ts instead,
 * which reports what goes wrong.
 */
export function remembered(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** A remembered value written as JSON; `otherwise` when there is none or it can't be read. */
export function rememberedJson<T>(key: string, otherwise: T): T {
  const text = remembered(key);
  if (text === null) return otherwise;
  try {
    return JSON.parse(text) as T;
  } catch {
    return otherwise;
  }
}

export function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* a convenience only */
  }
}

export function forget(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* a convenience only */
  }
}
