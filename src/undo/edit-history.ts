import { readFile, writeFile } from 'node:fs/promises';
import { insideProject } from '../tools/inside-project.ts';
import { reverseEdit, type Edit } from './reverse-edit.ts';

export type Plan = { path: string; changes: string[]; kept: string[]; apply: () => Promise<void> };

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
    const { text, changes, kept } = await reverseEdit(edit, now);

    const apply = async () => {
      if ((await this.#read(path)) !== now) throw new Error(`${path} was changed again, so nothing was done`);
      if (text !== now) {
        await writeFile(await insideProject(this.#project, path), text);
        to.push({ path, before: now, after: text });
      }
      from.pop();
    };
    return { path, changes, kept, apply };
  }

  async #read(path: string): Promise<string> {
    try {
      return await readFile(await insideProject(this.#project, path), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error(`${path} no longer exists`);
      throw error;
    }
  }
}
