import { Approval } from '../permissions/permissions.ts';
import { runInSandbox } from '../sandbox/run-in-sandbox.ts';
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
  async run({ command }, { project, signal, trackChanges }) {
    const { outcome, output } = await runInSandbox(command, { project, signal, trackChanges });
    return `${outcome}\n${output}`;
  },
});
