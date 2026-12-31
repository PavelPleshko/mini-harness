import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

const OUR_FOLDERS = /^[0-9a-f]{32}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export async function deleteOldSnapshots(store: string, keepDays: number) {
  const entries = await readdir(store, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory() || !OUR_FOLDERS.test(entry.name)) continue;
    const folder = join(store, entry.name);
    const lastSnapshot = await stat(join(folder, 'index')).catch(() => stat(folder));
    if (Date.now() - lastSnapshot.mtimeMs > keepDays * DAY_MS) await rm(folder, { recursive: true, force: true });
  }
}
