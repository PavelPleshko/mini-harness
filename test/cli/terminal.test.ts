import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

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
