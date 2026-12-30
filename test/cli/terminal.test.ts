import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { Terminal } from '../../src/cli/terminal.ts';
import { Answer, Approval } from '../../src/permissions/permissions.ts';
import type { Tool } from '../../src/tools/types.ts';

test('keeps lines that arrive before anyone reads them', () => {
  const script = `
    import { Terminal } from ${JSON.stringify(pathToFileURL(resolve('src/cli/terminal.ts')).href)};
    const terminal = new Terminal();
    await new Promise((resolve) => setTimeout(resolve, 200));
    for await (const line of terminal.lines()) console.log('got ' + line);
  `;
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    input: 'one\ntwo\n',
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.equal(stderr, '');
  assert.equal(status, 0);
  assert.match(stdout, /got one\n[^]*got two\n/);
});

const TOOL = { name: 'bash', approval: Approval.PER_INPUT } as Tool;
const paste = (text: string) => `\x1b[200~${text}\x1b[201~`;

function fakeTerminal() {
  const input = new PassThrough();
  const output = Object.assign(new PassThrough({ encoding: 'utf8' }), { isTTY: true, columns: 80 });
  const terminal = new Terminal({ input, output });
  const type = async (text: string) => {
    input.write(text);
    await nextTurn();
    await nextTurn();
  };
  return { terminal, type, shown: () => String(output.read() ?? '') };
}

async function firstLines(terminal: Terminal, count: number): Promise<string[]> {
  const lines: string[] = [];
  for await (const line of terminal.lines()) if (lines.push(line) === count) break;
  return lines;
}

test('several pasted lines are one message, sent with Enter', async () => {
  const { terminal, type } = fakeTerminal();
  await type(`Fix this: ${paste('one\r\ttwo\r\rfour')} please\r`);
  await type('next\r');
  assert.deepEqual(await firstLines(terminal, 2), ['Fix this: one\n\ttwo\n\nfour please', 'next']);
  terminal.close();
});

test('a backslash at the end of a line continues the message', async () => {
  const { terminal, type } = fakeTerminal();
  await type('one\\\rtwo\r');
  assert.deepEqual(await firstLines(terminal, 1), ['one\ntwo']);
  terminal.close();
});

test('pasted text never answers a question, typed text does', async () => {
  for (const text of ['y', 'y\r', 'text\ry', 'y\rtext']) {
    const { terminal, type, shown } = fakeTerminal();
    const answer = terminal.askPermission(TOOL);
    await type(`${paste(text)}\r`);
    assert.match(shown(), /ignored/);
    await type('y\r');
    assert.equal(await answer, Answer.YES);
    terminal.close();
  }
});

test('a paste that started before the question does not answer it', async () => {
  const { terminal, type } = fakeTerminal();
  await type(paste('text\ry'));
  const answer = terminal.askPermission(TOOL);
  await type('\r');
  await type('\r');
  assert.equal(await answer, Answer.NO);
  terminal.close();
});

test('a line sent before the question is a message, not the answer', async () => {
  const { terminal, type } = fakeTerminal();
  await type('y\r');
  const answer = terminal.askPermission(TOOL);
  await type('\r');
  assert.equal(await answer, Answer.NO);
  assert.deepEqual(await firstLines(terminal, 1), ['y']);
  terminal.close();
});

test('cancelling or closing answers no', async () => {
  const { terminal } = fakeTerminal();
  const cancel = new AbortController();
  const cancelled = terminal.askPermission(TOOL, cancel.signal);
  cancel.abort();
  assert.equal(await cancelled, Answer.NO);
  const closed = terminal.confirm('Apply?');
  terminal.close();
  assert.equal(await closed, false);
});

test('asks the terminal to mark pasted text, and to stop when closed', () => {
  const { terminal, shown } = fakeTerminal();
  assert.match(shown(), /\x1b\[\?2004h/);
  terminal.close();
  assert.match(shown(), /\x1b\[\?2004l/);
});

test('says that a paste of several lines waits for Enter, until it is sent', async () => {
  const { terminal, type, shown } = fakeTerminal();
  await type(paste('one\rtwo'));
  assert.match(shown(), /\[2 lines pasted, press Enter to send\]/);
  await type('\r');
  assert.match(shown(), /\r\n\r\x1b\[K$/, 'the hint is removed');
  assert.deepEqual(await firstLines(terminal, 1), ['one\ntwo']);
  terminal.close();
});

test('the hint also counts a line that was copied with its line end', async () => {
  const { terminal, type, shown } = fakeTerminal();
  await type(paste('one\r'));
  assert.match(shown(), /\[1 line pasted, press Enter to send\]/);
  terminal.close();
});

test('shows no hint for a paste within one line, or while a question is open', async () => {
  const { terminal, type, shown } = fakeTerminal();
  await type(paste('one'));
  assert.doesNotMatch(shown(), /press Enter/);
  await type('\r');
  const answer = terminal.askPermission(TOOL);
  await type(paste('a\rb'));
  assert.doesNotMatch(shown(), /press Enter/);
  await type('\r');
  await type('n\r');
  assert.equal(await answer, Answer.NO);
  terminal.close();
});
