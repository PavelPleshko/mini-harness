import { Approval } from '../permissions/permissions.ts';
import { runCommand } from '../shared/utils/run-command.ts';
import { defineTool } from './define-tool.ts';

export const bash = defineTool({
  name: 'bash',
  description:
    'Run a shell command in the project root, for example to run the tests. ' +
    'It gets no input and is stopped after 60 seconds.',
  params: {
    command: { type: 'string', description: 'The command to run' },
  },
  approval: Approval.PER_INPUT,
  async run({ command }, { project, signal }) {
    const { OPENROUTER_API_KEY, ...env } = process.env;
    const { outcome, output } = await runCommand(command, {
      cwd: project,
      signal,
      env,
      timeoutMs: 60_000,
      maxOutput: 1_000_000,
    });
    return `${outcome}\n${output}`;
  },
});
