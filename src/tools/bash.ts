import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Approval } from '../permissions/permissions.ts';
import { sandboxed, sandboxEnvironment } from '../sandbox/sandbox.ts';
import { runCommand } from '../shared/utils/run-command.ts';
import { defineTool } from './define-tool.ts';

export const bash = defineTool({
  name: 'bash',
  description:
    'Run a shell command in the project root, for example to run the tests. ' +
    'It gets no input and is stopped after 60 seconds. It runs in a sandbox: no internet, ' +
    'no files outside the project, no secret files, and no changes to .git. ' +
    'If the sandbox blocks something, tell the user instead of trying another way.',
  params: {
    command: { type: 'string', description: 'The command to run' },
  },
  approval: Approval.PER_INPUT,
  async run({ command }, { project, signal, trackChanges = (_, work) => work() }) {
    const root = await realpath(project);
    const temp = await realpath(await mkdtemp(join(tmpdir(), 'mini-harness-')));
    try {
      const commandLine = sandboxed(command, { project: root, temp });
      const { outcome, output } = await trackChanges(command, () =>
        runCommand(commandLine, {
          cwd: root,
          signal,
          env: sandboxEnvironment(temp),
          timeoutMs: 60_000,
          maxOutput: 1_000_000,
        }),
      );
      return `${outcome}\n${output}`;
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
});
