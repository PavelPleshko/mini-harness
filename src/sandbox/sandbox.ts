import { linux } from './systems/linux.ts';
import { macos } from './systems/macos.ts';
import { windows } from './systems/windows.ts';
import type { CommandLine, Folders, Sandbox } from './types.ts';

const SYSTEMS: Partial<Record<NodeJS.Platform, Sandbox>> = {
  darwin: macos,
  linux,
  win32: windows,
};
const PASSED_ON = ['PATH', 'LANG', 'TERM'];

export function sandboxed(command: string, folders: Folders, platform = process.platform): CommandLine {
  const sandbox = SYSTEMS[platform];
  if (!sandbox) throw new Error(`Commands are turned off: there is no sandbox for ${platform}`);
  return sandbox(command, folders);
}

export function sandboxEnvironment(temp: string): NodeJS.ProcessEnv {
  const passedOn = PASSED_ON.map((name) => [name, process.env[name]] as const);
  return { ...Object.fromEntries(passedOn.filter(([, value]) => value)), HOME: temp, TMPDIR: temp };
}
