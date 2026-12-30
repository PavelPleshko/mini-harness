import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { isSecret } from '../tools/secret-files.ts';
import { HiddenGit } from './hidden-git.ts';

const MAX_NEW_FILE_SIZE = 2 * 1024 * 1024;

export const FileChange = { CREATED: 'created', CHANGED: 'changed', DELETED: 'deleted' } as const;
export type FileChange = (typeof FileChange)[keyof typeof FileChange];
export type ChangedFile = { path: string; change: FileChange };

const CHANGES: Record<string, FileChange> = { A: FileChange.CREATED, D: FileChange.DELETED };

export class Snapshots {
  #project: string;
  #store: string;
  #git: Promise<HiddenGit> | undefined;

  constructor(project: string, store: string) {
    this.#project = project;
    this.#store = store;
  }

  async take(): Promise<string> {
    const git = await (this.#git ??= this.#open());
    const leftOut = await this.#filesToLeaveOut(git);
    const wanted = ['.', ...leftOut.map((path) => `:(exclude,literal)${path}`)];
    await git.run(['add', '--all', '--pathspec-from-file=-', '--pathspec-file-nul'], wanted.join('\0'));
    return (await git.run(['write-tree'])).trim();
  }

  async compare(before: string, after: string): Promise<ChangedFile[]> {
    const git = await (this.#git ??= this.#open());
    const output = await git.run(['diff-tree', '-r', '-z', '--no-renames', '--name-status', before, after]);
    const parts = output.split('\0').slice(0, -1);
    return parts.flatMap((status, index) => {
      if (index % 2 === 1) return [];
      return [{ path: parts[index + 1]!, change: CHANGES[status] ?? FileChange.CHANGED }];
    });
  }

  async #open(): Promise<HiddenGit> {
    const project = await realpath(this.#project);
    if (!relative(project, this.#store).startsWith('..')) {
      throw new Error('this folder is too big, it contains the snapshots themselves');
    }
    const name = createHash('sha256').update(project).digest('hex').slice(0, 32);
    const git = new HiddenGit(join(this.#store, name), project);
    await git.prepare();
    return git;
  }

  async #filesToLeaveOut(git: HiddenGit): Promise<string[]> {
    const output = await git.run(['ls-files', '-z', '--others', '--exclude-standard']);
    const files = output.split('\0').filter(Boolean);
    const leaveOut = await Promise.all(files.map((path) => this.#mustLeaveOut(path)));
    return files.filter((_, index) => leaveOut[index]).map((path) => path.replace(/\/$/, ''));
  }

  async #mustLeaveOut(path: string): Promise<boolean> {
    const isOtherRepository = path.endsWith('/');
    if (isOtherRepository || isSecret(path.replaceAll('/', sep))) return true;
    const stats = await lstat(join(this.#project, path)).catch(() => undefined);
    return !stats || stats.size > MAX_NEW_FILE_SIZE;
  }
}
