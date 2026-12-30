import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatChanges } from '../../src/cli/format-changes.ts';
import { FileChange } from '../../src/snapshots/snapshots.ts';

const deleted = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ path: `${index}.txt`, change: FileChange.DELETED }));

test('lists the files with what happened to them', () => {
  const files = deleted(2);

  const text = formatChanges(files);

  assert.equal(text, '  Files changed by this command:\n    deleted: 0.txt\n    deleted: 1.txt');
});

test('shortens a long list', () => {
  const files = deleted(12);

  const lines = formatChanges(files).split('\n');

  assert.equal(lines.length, 12);
  assert.equal(lines.at(-1), '    and 2 more');
});
