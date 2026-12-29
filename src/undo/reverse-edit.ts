import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type FileText = string | null;
export type Edit = { path: string; before: FileText; after: FileText };
type Reversed = { text: FileText; changes: string[]; kept: string[] };

const MARKER_SIZE = 40;
const MOST_CONFLICTS = 127;

export async function reverseEdit({ before, after }: Edit, now: FileText): Promise<Reversed> {
  const folder = await mkdtemp(join(tmpdir(), 'mini-undo-'));
  try {
    await Promise.all(Object.entries({ before, after, now }).map(([name, text]) => writeFile(join(folder, name), text ?? '')));
    const merge = ['merge-file', '-p', '-q', `--marker-size=${MARKER_SIZE}`];
    const text = await git(folder, [...merge, '--ours', 'now', 'after', 'before'], 0);
    const conflicts = await git(folder, [...merge, 'now', 'after', 'before'], MOST_CONFLICTS);

    await writeFile(join(folder, 'result'), text);
    const diff = await git(folder, ['diff', '--no-index', '--no-ext-diff', '--no-color', '-U0', 'now', 'result'], 1);
    const noFile = text === '' && before === null;
    return { text: noFile ? null : text, changes: changedLines(diff), kept: keptLines(conflicts) };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function git(folder: string, args: string[], highestGoodCode: number): Promise<string> {
  const settings = ['-c', 'merge.conflictStyle=merge', '-c', 'core.autocrlf=false'];
  return new Promise((resolve, reject) => {
    execFile('git', [...settings, ...args], { cwd: folder, maxBuffer: 100_000_000 }, (error, stdout, stderr) => {
      if (!error) return resolve(stdout);
      if (error.code === 'ENOENT') return reject(new Error('Undo needs Git to be installed'));
      if (typeof error.code === 'number' && error.code <= highestGoodCode) return resolve(stdout);
      reject(new Error(`Git could not compare the files: ${stderr.trim() || error.message}`));
    });
  });
}

function changedLines(diff: string): string[] {
  const start = diff.indexOf('\n@@');
  if (start === -1) return [];
  const lines = diff.slice(start).split('\n');
  return lines.filter((line) => /^[-+]/.test(line)).map((line) => `${line[0]} ${line.slice(1)}`);
}

function keptLines(conflicts: string): string[] {
  const kept: string[] = [];
  let mine = false;
  for (const line of conflicts.split(/\r?\n/)) {
    if (line.startsWith('<'.repeat(MARKER_SIZE))) mine = true;
    else if (line.startsWith('='.repeat(MARKER_SIZE))) mine = false;
    else if (mine) kept.push(line);
  }
  return kept;
}
