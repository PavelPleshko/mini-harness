import { test } from 'node:test';
import assert from 'node:assert/strict';
import { truncate } from '../../../src/shared/utils/truncate.ts';

test('leaves short text alone', () => {
  assert.equal(truncate('hello', 5), 'hello');
});

test('keeps the start and the end of long text', () => {
  assert.equal(truncate('aaaaaXXXbbbbb', 10), 'aaaaa\n[3 characters left out]\nbbbbb');
});
