import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCommand } from '../shared/utils/run-command.ts';
import type { TrackChanges } from '../snapshots/track-changes.ts';
import { sandboxed, sandboxEnvironment } from './sandbox.ts';

type Options = { project: string; signal?: AbortSignal | undefined; trackChanges?: TrackChanges | undefined };

export async function runInSandbox(command: string, options: Options): Promise<{ outcome: string; output: string }> {
  const { project, signal, trackChanges = (_, work) => work() } = options;
  const root = await realpath(project);
  const temp = await realpath(await mkdtemp(join(tmpdir(), 'mini-harness-')));
  try {
    const commandLine = sandboxed(command, { project: root, temp });
    return await trackChanges(command, () =>
      runCommand(commandLine, {
        cwd: root,
        signal,
        env: sandboxEnvironment(temp),
        timeoutMs: 60_000,
        maxOutput: 1_000_000,
      }),
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
