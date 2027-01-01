/** Talks to the dev-server file API (src/server). */
import type { SourceFile } from '../engine/loader';

export interface Snapshot {
  data: SourceFile[];
  profile: string | null;
  layouts: string[];
}

/** The answer, or its error thrown in the server's own words. */
export async function okResponse(res: Response): Promise<Response> {
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      msg = ((await res.json()) as { error?: string }).error ?? msg;
    } catch {
      /* not JSON */
    }
    throw new Error(msg);
  }
  return res;
}

export const fetchSnapshot = async (): Promise<Snapshot> => (await okResponse(await fetch('/api/files'))).json() as Promise<Snapshot>;

export async function saveManualEntry(category: string, entry: Record<string, unknown>): Promise<void> {
  await okResponse(
    await fetch(`/api/manual/${encodeURIComponent(category)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
    }),
  );
}

export async function deleteManualEntry(category: string, id: string): Promise<void> {
  await okResponse(await fetch(`/api/manual/${encodeURIComponent(category)}/${encodeURIComponent(id)}`, { method: 'DELETE' }));
}
