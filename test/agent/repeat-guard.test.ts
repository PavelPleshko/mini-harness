import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RepeatGuard } from '../../src/agent/repeat-guard.ts';

const look = (path: string) => ({ type: 'tool_use', id: 'x', name: 'read_file', input: { path } }) as const;
const run = (command: string) => ({ type: 'tool_use', id: 'x', name: 'bash', input: { command } }) as const;

test('warns at the third same call and stops at the fifth', () => {
  const guard = new RepeatGuard();
  assert.deepEqual([1, 2, 3, 4, 5].map(() => guard.check(look('a'), false)), ['fine', 'fine', 'warn', 'warn', 'stop']);
  assert.equal(guard.check(look('b'), false), 'fine');
});

test('running the tests after every new change is not a repeat', () => {
  const guard = new RepeatGuard();
  for (let change = 1; change <= 6; change++) {
    assert.equal(guard.check(run(`fix ${change}`), true), 'fine');
    assert.equal(guard.check(run('npm test'), true), 'fine');
  }
});

test('notices going back and forth between the same calls', () => {
  const guard = new RepeatGuard();
  const results = Array.from({ length: 6 }, () => [guard.check(run('a'), true), guard.check(run('b'), true)]).flat();
  assert.ok(results.includes('stop'));
});
