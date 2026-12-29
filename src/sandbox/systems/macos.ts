import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  EXAMPLES,
  SECRET_BEGINNINGS,
  SECRET_ENDINGS,
  SECRET_FOLDERS,
  SECRET_NAMES,
} from '../../tools/secret-files.ts';
import type { Folders, Sandbox } from '../types.ts';

const RULES = readFileSync(join(import.meta.dirname, 'macos.sb'), 'utf8');

export const macos: Sandbox = (command, folders) => {
  const settings = Object.entries(settingsFor(folders)).flatMap(([name, value]) => ['-D', `${name}=${value}`]);
  return ['/usr/bin/sandbox-exec', ...settings, '-p', RULES, '/bin/bash', '-c', command];
};

function settingsFor({ project, temp }: Folders) {
  const inProject = `^${escape(project)}/(.*/)?`;
  return {
    PROJECT: project,
    TEMP: temp,
    NODE: dirname(dirname(process.execPath)),
    GIT_FOLDER: `${inProject}${anyOf(['.git'])}(/.*)?$`,
    SECRET_NAMES: `${inProject}${anyOf(SECRET_NAMES)}$`,
    SECRET_BEGINNINGS: `${inProject}${anyOf(SECRET_BEGINNINGS)}[^/]*$`,
    SECRET_ENDINGS: `${inProject}[^/]*${anyOf(SECRET_ENDINGS)}$`,
    SECRET_EXAMPLES: `${inProject}${anyOf(EXAMPLES)}$`,
    SECRET_FOLDERS: `${inProject}${anyOf(SECRET_FOLDERS)}(/.*)?$`,
  };
}

function anyOf(texts: string[]): string {
  return `(${texts.map((text) => ignoreCase(escape(text))).join('|')})`;
}

function escape(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
}

function ignoreCase(pattern: string): string {
  return pattern.replace(/[a-z]/g, (letter) => `[${letter}${letter.toUpperCase()}]`);
}
