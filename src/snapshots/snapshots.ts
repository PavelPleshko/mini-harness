import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { isSecret } from '../tools/secret-files.ts';
import type { Edit } from '../undo/reverse-edit.ts';
import { HiddenGit } from './hidden-git.ts';

const MAX_NEW_FILE_SIZE = 2 * 1024 * 1024;

export const FileChange = { CREATED: 'created', CHANGED: 'changed', DELETED: 'deleted' } as const;
export type FileChange = (typeof FileChange)[keyof typeof FileChange];
export type ChangedFile = { path: string; change: FileChange; edit?: Edit | undefined };

const NO_FILE = '000000';
const EXECUTABLE = '100755';
const UNDOABLE = [NO_FILE, EXECUTABLE, '100644'];

type Side = { mode: string; id: string };
type Difference = { path: string; status: string; before: Side; after: Side };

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
    const differences = parse(await git.run(['diff-tree', '-r', '-z', '--no-renames', '--no-abbrev', before, after]));
    const contents = await readContents(git, differences.filter(isUndoable));
    return differences.map((difference) => ({
      path: difference.path,
      change: CHANGES[difference.status] ?? FileChange.CHANGED,
      edit: isUndoable(difference) ? toEdit(difference, contents) : undefined,
    }));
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

function parse(output: string): Difference[] {
  const parts = output.split('\0').slice(0, -1);
  return parts.flatMap((part, index) => {
    if (index % 2 === 1) return [];
    const [modeBefore = '', modeAfter = '', idBefore = '', idAfter = '', status = ''] = part.slice(1).split(' ');
    const before = { mode: modeBefore, id: idBefore };
    return [{ path: parts[index + 1]!, status, before, after: { mode: modeAfter, id: idAfter } }];
  });
}

function isUndoable({ before, after }: Difference): boolean {
  return before.id !== after.id && [before, after].every(({ mode }) => UNDOABLE.includes(mode));
}

async function readContents(git: HiddenGit, differences: Difference[]): Promise<Map<string, Buffer>> {
  const files = differences.flatMap(({ before, after }) => [before, after]).filter(({ mode }) => mode !== NO_FILE);
  const ids = [...new Set(files.map(({ id }) => id))];
  if (ids.length === 0) return new Map();

  const output = await git.runForBytes(['cat-file', '--batch'], `${ids.join('\n')}\n`);
  const contents = new Map<string, Buffer>();
  let position = 0;
  for (const id of ids) {
    const start = output.indexOf('\n', position) + 1;
    const size = Number(output.toString('latin1', position, start).split(' ')[2]);
    contents.set(id, output.subarray(start, start + size));
    position = start + size + 1;
  }
  return contents;
}

function toEdit({ path, before, after }: Difference, contents: Map<string, Buffer>): Edit {
  const bytes = [contents.get(before.id), contents.get(after.id)];
  const encoding = bytes.every((content) => !content || isText(content)) ? 'utf8' : 'latin1';
  const [textBefore = null, textAfter = null] = bytes.map((content) => content?.toString(encoding));
  const executable = before.mode === EXECUTABLE || after.mode === EXECUTABLE;
  return { path, before: textBefore, after: textAfter, encoding, executable };
}

function isText(content: Buffer): boolean {
  return isUtf8(content) && !content.includes(0);
}
