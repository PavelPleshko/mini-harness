import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { writableInProject } from '../tools/inside-project.ts';
import { reverseEdit, type Edit, type FileText } from './reverse-edit.ts';

export const Effect = { NOTHING: 'nothing', CHANGE: 'change', CREATE: 'create', DELETE: 'delete' } as const;
export type Effect = (typeof Effect)[keyof typeof Effect];

export type Plan = { path: string; effect: Effect; changes: string[]; kept: string[]; apply: () => Promise<void> };

export class EditHistory {
  #project: string;
  #done: Edit[] = [];
  #undone: Edit[] = [];

  constructor(project: string) {
    this.#project = project;
  }

  record = (edit: Edit) => {
    this.#done.push(edit);
    this.#undone = [];
  };

  planUndo(): Promise<Plan | undefined> {
    return this.#plan(this.#done, this.#undone);
  }

  planRedo(): Promise<Plan | undefined> {
    return this.#plan(this.#undone, this.#done);
  }

  async #plan(from: Edit[], to: Edit[]): Promise<Plan | undefined> {
    const edit = from.at(-1);
    if (!edit) return undefined;
    const { path } = edit;
    const now = await this.#read(path);
    const deletedEditedFile = now === null && edit.before !== null && edit.after !== null;
    const { text, changes, kept } = deletedEditedFile
      ? { text: now, changes: [`${path} was deleted; nothing to undo.`], kept: [] }
      : await reverseEdit(edit, now);

    const apply = async () => {
      if ((await this.#read(path)) !== now) throw new Error(`${path} was changed again, so nothing was done`);
      if (text !== now) {
        await this.#write(path, text);
        to.push({ path, before: now, after: text });
      }
      from.pop();
    };
    return { path, effect: effectOf(now, text), changes, kept, apply };
  }

  async #read(path: string): Promise<FileText> {
    try {
      return await readFile(await writableInProject(this.#project, path), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async #write(path: string, text: FileText) {
    const file = await writableInProject(this.#project, path);
    if (text === null) return rm(file);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
  }
}

function effectOf(now: FileText, text: FileText): Effect {
  if (text === now) return Effect.NOTHING;
  if (now === null) return Effect.CREATE;
  return text === null ? Effect.DELETE : Effect.CHANGE;
}
