import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatChanges } from '../../src/cli/format-changes.ts';
import { FileChange } from '../../src/snapshots/snapshots.ts';

test('lists the files and shortens a long list', () => {
  const files = Array.from({ length: 12 }, (_, index) => ({ path: `${index}.txt`, change: FileChange.DELETED }));
  const lines = formatChanges(files).split('\n');
  assert.equal(lines[1], '    deleted: 0.txt');
  assert.equal(lines.at(-1), '    and 2 more');
  assert.equal(lines.length, 12);
});
