import { dirname } from 'node:path';
import { createProfile } from './profile.ts';

const SANDBOX = '/usr/bin/sandbox-exec';
const PASSED_ON = ['PATH', 'LANG', 'TERM'];

type Folders = { project: string; temp: string };

export function sandboxed(
  command: string,
  { project, temp }: Folders,
  platform: string = process.platform,
): [string, ...string[]] {
  if (platform !== 'darwin') throw new Error('Commands are turned off: running them needs the macOS sandbox');

  const node = dirname(dirname(process.execPath));
  const folders = Object.entries({ PROJECT: project, TEMP: temp, NODE: node });
  const settings = folders.flatMap(([name, folder]) => ['-D', `${name}=${folder}`]);
  return [SANDBOX, ...settings, '-p', createProfile(project), '/bin/bash', '-c', command];
}

export function sandboxEnvironment(temp: string): NodeJS.ProcessEnv {
  const passedOn = PASSED_ON.map((name) => [name, process.env[name]] as const);
  return { ...Object.fromEntries(passedOn.filter(([, value]) => value)), HOME: temp, TMPDIR: temp };
}
