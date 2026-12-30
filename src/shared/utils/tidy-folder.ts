import { chmodSync, existsSync, lstatSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const OUR_FILES = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z(-[0-9a-f]{8})?\.jsonl$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export function tidyFolder(folder: string, keepDays: number) {
  if (!existsSync(folder)) return;
  chmodSync(folder, 0o700);
  for (const name of readdirSync(folder)) {
    const file = join(folder, name);
    const stats = lstatSync(file, { throwIfNoEntry: false });
    if (!OUR_FILES.test(name) || !stats?.isFile()) continue;
    if (Date.now() - stats.mtimeMs > keepDays * DAY_MS) rmSync(file, { force: true });
    else chmodSync(file, 0o600);
  }
}
