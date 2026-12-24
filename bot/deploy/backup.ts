/**
 * Nightly backup (og-bot-backup.timer): a consistent copy of the database plus the pictures, kept 14 days, in
 * /var/lib/og-bot/backups. For an off-server copy, also turn on Oracle's boot volume backups (see bot/README.md).
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';

const dir = process.env.BOT_DATA_DIR || '/var/lib/og-bot';
const keepDays = 14;
const stamp = new Date().toISOString().slice(0, 10);
const out = join(dir, 'backups', stamp);
mkdirSync(out, { recursive: true });
const db = new Database(join(dir, 'bot.sqlite'), { readonly: true });
await db.backup(join(out, 'bot.sqlite'));
db.close();
for (const sub of ['traits', 'submissions']) if (existsSync(join(dir, sub))) cpSync(join(dir, sub), join(out, sub), { recursive: true });
const cutoff = Date.now() - keepDays * 86400_000;
for (const name of readdirSync(join(dir, 'backups'))) {
  const t = Date.parse(name);
  if (Number.isFinite(t) && t < cutoff) rmSync(join(dir, 'backups', name), { recursive: true, force: true });
}
console.log(`Backed up to ${out}`);
