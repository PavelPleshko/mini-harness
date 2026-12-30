import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readdirSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFileLog } from '../../../src/shared/utils/log.ts';
import { tidyFolder } from '../../../src/shared/utils/tidy-folder.ts';

const LOG = '2026-01-01T10-00-00.000Z.jsonl';
const CHAT = '2026-01-02T10-00-00.000Z-1a2b3c4d.jsonl';
const mode = (path: string) => (statSync(path).mode & 0o777).toString(8);

function folderWith(files: Record<string, number>): string {
  const folder = mkdtempSync(join(tmpdir(), 'mini-harness-'));
  for (const [name, daysOld] of Object.entries(files)) {
    const file = join(folder, name);
    writeFileSync(file, 'text', { mode: 0o644 });
    const time = Date.now() / 1000 - daysOld * 24 * 60 * 60;
    utimesSync(file, time, time);
  }
  return folder;
}

test('deletes only our own files that are too old', () => {
  const recent = '2026-01-03T10-00-00.000Z.jsonl';
  const folder = folderWith({ [LOG]: 15, [CHAT]: 15, [recent]: 13, 'notes.txt': 99, 'mine.jsonl': 99 });
  tidyFolder(folder, 14);
  assert.deepEqual(readdirSync(folder).sort(), [recent, 'mine.jsonl', 'notes.txt'].sort());
});

test('makes the folder and its files private, but follows no links', () => {
  const folder = folderWith({ [LOG]: 1 });
  const outside = join(folderWith({ 'other.txt': 99 }), 'other.txt');
  symlinkSync(outside, join(folder, CHAT));
  chmodSync(folder, 0o755);
  tidyFolder(folder, 14);
  assert.deepEqual([mode(folder), mode(join(folder, LOG)), mode(outside)], ['700', '600', '644']);
});

test('a missing folder is fine', () => {
  tidyFolder(join(folderWith({}), 'missing'), 14);
});

test('new logs are private', () => {
  const folder = join(folderWith({}), 'logs');
  const { file, log } = createFileLog(folder);
  log({ kind: 'request', body: {} });
  assert.deepEqual([mode(folder), mode(file)], ['700', '600']);
});
