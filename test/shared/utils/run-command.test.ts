import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { runCommand } from '../../../src/shared/utils/run-command.ts';

const options = { cwd: '.', env: process.env, timeoutMs: 5000, maxOutput: 1000 };

function isRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test('returns the outcome and all output', async () => {
  assert.deepEqual(await runCommand(['bash', '-c', 'echo out; echo err >&2; exit 3'], options), {
    outcome: 'exit code 3',
    output: 'out\nerr\n',
  });
});

test('stops a command that hangs, and everything it started', async () => {
  const { outcome, output } = await runCommand(['bash', '-c', 'sleep 30 & echo $!; wait'], { ...options, timeoutMs: 300 });
  assert.equal(outcome, 'stopped after 0.3 seconds');
  await sleep(100);
  assert.equal(isRunning(Number(output)), false);
});

test('leaves nothing running in the background', async () => {
  const { output } = await runCommand(['bash', '-c', 'sleep 30 >/dev/null 2>&1 & echo $!'], options);
  await sleep(100);
  assert.equal(isRunning(Number(output)), false);
});

test('stops a command that prints without end', async () => {
  const { outcome, output } = await runCommand(['bash', '-c', 'yes'], options);
  assert.equal(outcome, 'stopped: too much output');
  assert.equal(output.length, 1000);
});

test('gives commands no input to wait for', async () => {
  assert.equal((await runCommand(['bash', '-c', 'read name'], options)).outcome, 'exit code 1');
});

test('stops when cancelled', async () => {
  const signal = AbortSignal.timeout(200);
  const { outcome, output } = await runCommand(['bash', '-c', 'sleep 30 & echo $!; wait'], { ...options, signal });
  assert.equal(outcome, 'cancelled by the user');
  await sleep(100);
  assert.equal(isRunning(Number(output)), false);
});
