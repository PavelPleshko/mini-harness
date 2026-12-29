import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { sandboxed } from '../../src/sandbox/sandbox.ts';
import { bash } from '../../src/tools/bash.ts';

const options = { skip: process.platform !== 'darwin' && 'the sandbox needs macOS' };

let parent: string;
let project: string;
beforeEach(async () => {
  parent = await realpath(await mkdtemp(join(tmpdir(), 'mini-harness-')));
  project = join(parent, 'my "project" (1)');
  await mkdir(join(project, '.git/hooks'), { recursive: true });
  await writeFile(join(parent, 'other.txt'), 'private');
  await writeFile(join(project, 'a.txt'), 'hello');
});
afterEach(() => rm(parent, { recursive: true, force: true }));

const run = (command: string) => bash.run({ command }, { project });

test('normal work in the project is possible', options, async () => {
  assert.equal(await run('echo hi > b.txt && cat a.txt b.txt && node -p 1+1'), 'exit code 0\nhellohi\n2\n');
  assert.equal(await run('echo x > "$TMPDIR/t" && cat "$TMPDIR/t"'), 'exit code 0\nx\n');
});

test('nothing outside the project can be read or changed', options, async () => {
  await symlink(join(parent, 'other.txt'), join(project, 'link.txt'));
  assert.equal(await readFile(join(project, 'link.txt'), 'utf8'), 'private', 'readable without the sandbox');
  for (const command of ['cat ../other.txt', 'cat link.txt', `ls "${homedir()}"`, 'node -e "fs.readFileSync(\'../other.txt\')"']) {
    const result = await run(command);
    assert.doesNotMatch(result, /private|^exit code 0/, command);
  }
  await run('echo x > ../new.txt; echo x > link.txt; rm ../other.txt; mv ../other.txt .');
  assert.equal(existsSync(join(parent, 'new.txt')), false);
  assert.equal(await readFile(join(parent, 'other.txt'), 'utf8'), 'private');
});

test('secret files cannot be read, copied, moved or changed', options, async () => {
  await mkdir(join(project, 'config/.ssh'), { recursive: true });
  const secrets = ['.env', 'config/.ENV.Local', 'config/server.pem', 'config/.ssh/config'];
  for (const file of secrets) await writeFile(join(project, file), 'TOKEN');
  await writeFile(join(project, '.env.example'), 'example');

  for (const file of secrets) {
    const result = await run(`cat ${file}; cp ${file} x1; mv ${file} x2; ln ${file} x3; echo y > ${file}; cat x1 x2 x3`);
    assert.doesNotMatch(result, /TOKEN/, file);
    assert.equal(await readFile(join(project, file), 'utf8'), 'TOKEN');
  }
  assert.doesNotMatch(await run('mv config/.ssh x; cat x/config; mv config y; cat y/.ENV.Local; cat y/.ssh/config'), /TOKEN/);
  assert.equal(await run('cat .env.example'), 'exit code 0\nexample');
});

test('git hooks and settings cannot be changed', options, async () => {
  await run('echo x > .git/hooks/pre-commit; echo x > .git/config; mv .git old; mkdir -p sub/.git');
  assert.equal(existsSync(join(project, '.git/hooks/pre-commit')), false);
  assert.equal(existsSync(join(project, '.git/config')), false);
  assert.equal(existsSync(join(project, 'old')), false);
  assert.equal(existsSync(join(project, 'sub/.git')), false);
});

test('there is no network, not even on this computer', options, async () => {
  let visits = 0;
  const server = createServer((_, response) => response.end(String(++visits)));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await (await fetch(`http://127.0.0.1:${port}`)).text();
  assert.equal(visits, 1, 'reachable without the sandbox');

  await run(`curl -sS -m 3 http://127.0.0.1:${port}`);
  server.closeAllConnections();
  server.close();
  assert.equal(visits, 1);
});

test('other programs cannot be stopped, watched or started', options, async () => {
  const other = spawn('sleep', ['30'], { env: { SECRET_VALUE: 'TOKEN' } });
  assert.doesNotMatch(await run(`kill ${other.pid}`), /^exit code 0/);
  assert.doesNotMatch(await run(`ps eww -p ${other.pid}`), /TOKEN/);
  assert.doesNotMatch(await run('open -Ra Finder'), /^exit code 0/);
  assert.equal(other.exitCode ?? other.signalCode, null);
  other.kill();
});

test('commands get only the settings they need', options, async () => {
  process.env.MY_PASSWORD = 'TOKEN';
  try {
    assert.doesNotMatch(await run('env'), /TOKEN/);
  } finally {
    delete process.env.MY_PASSWORD;
  }
});

test('leaves no temporary folder behind', options, async () => {
  const folder = (await run('echo "$TMPDIR"')).split('\n')[1]!;
  assert.match(folder, /mini-harness/);
  assert.equal(existsSync(folder), false);
});

test('refuses to run on systems without a sandbox', () => {
  const settings = { project: '/project', temp: '/temp' };
  for (const system of ['linux', 'win32', 'freebsd'] as const) {
    assert.throws(() => sandboxed('echo hi', settings, system), /turned off: there is no sandbox/);
  }
});
