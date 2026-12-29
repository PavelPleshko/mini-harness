import { execFile } from 'node:child_process';
import { defineTool } from './define-tool.ts';

const TIMEOUT_MS = 60_000;

export const bash = defineTool({
  name: 'bash',
  description: 'Run a shell command in the project root, for example to run the tests.',
  params: {
    command: { type: 'string', description: 'The command to run' },
  },
  needsApproval: true,
  run: ({ command }, { project }) => {
    const { OPENROUTER_API_KEY, ...env } = process.env;
    const options = { cwd: project, env, timeout: TIMEOUT_MS };

    return new Promise((resolve) => {
      execFile('bash', ['-c', command], options, (error, stdout, stderr) => {
        const outcome = error?.killed ? 'stopped before it finished' : `exit code ${error?.code ?? 0}`;
        resolve(`${outcome}\n${stdout}${stderr}`);
      });
    });
  },
});
