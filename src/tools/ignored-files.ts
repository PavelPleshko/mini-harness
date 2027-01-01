import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { withoutGitVariables } from '../shared/utils/without-git-variables.ts';

const MAX_TIME_MS = 10_000;
const MAX_OUTPUT = 50_000_000;
const START_NO_PROGRAMS = ['-c', 'core.fsmonitor=false'];
const LIST_IGNORED = ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'];

export async function findIgnored(folder: string, signal?: AbortSignal): Promise<Set<string>> {
  const options = {
    cwd: folder,
    env: withoutGitVariables(process.env),
    timeout: MAX_TIME_MS,
    maxBuffer: MAX_OUTPUT,
    ...(signal && { signal }),
  };
  try {
    const { stdout } = await promisify(execFile)('git', [...START_NO_PROGRAMS, ...LIST_IGNORED], options);
    const paths = stdout.split('\0').filter(Boolean);
    return new Set(paths.map((path) => join(folder, path.replace(/\/$/, ''))));
  } catch {
    return new Set();
  }
}
