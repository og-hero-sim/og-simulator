/**
 * Questions from the server's own command line (deploy/ask.sh): a file "<name>.ask" in the folder makes the bot write its
 * answer into "<name>/", then the ask file goes. That way someone with a login on the server can get `/suggestions`
 * without Discord, and without the bot's token.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

export interface Answer {
  content: string;
  files?: { name: string; data: Buffer }[];
}
export type Ask = (say: (a: Answer) => Promise<void>) => Promise<void>;

export class Requests {
  private busy = false;
  constructor(private dir: string, private asks: Record<string, Ask>) {
    mkdirSync(dir, { recursive: true });
  }

  /** Called every few seconds. */
  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      for (const [name, ask] of Object.entries(this.asks)) {
        const file = join(this.dir, `${name}.ask`);
        if (!existsSync(file)) continue;
        const out = join(this.dir, name);
        rmSync(out, { recursive: true, force: true });
        mkdirSync(out);
        const said: string[] = [];
        try {
          await ask(async (a) => {
            said.push(a.content);
            for (const f of a.files ?? []) writeFileSync(join(out, basename(f.name)), f.data);
          });
        } catch (e) {
          said.push(`Failed: ${(e as Error)?.message ?? e}`);
        }
        writeFileSync(join(out, 'answer.txt'), `${said.join('\n')}\n`);
        rmSync(file, { force: true });
      }
    } finally {
      this.busy = false;
    }
  }
}
