import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { writableInProject } from '../tools/inside-project.ts';
import { reverseEdit, type Edit, type FileText } from './reverse-edit.ts';

export const Effect = {
  NOTHING: 'nothing',
  CHANGE: 'change',
  CREATE: 'create',
  DELETE: 'delete',
  GONE: 'gone',
} as const;
export type Effect = (typeof Effect)[keyof typeof Effect];

export type Plan = {
  path: string;
  effect: Effect;
  changes: string[];
  kept: string[];
  skipped: string[];
  apply: () => Promise<void>;
};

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
    const skipped: string[] = [];
    for (const edit of from.toReversed()) {
      const now = await this.#read(edit.path);
      const isGone = now === null && edit.after !== null;
      if (!isGone) return this.#planEdit(edit, now, skipped, from, to);
      skipped.push(edit.path);
    }
    const [path] = skipped;
    return path ? { path, effect: Effect.GONE, changes: [], kept: [], skipped, apply: async () => {} } : undefined;
  }

  async #planEdit(edit: Edit, now: FileText, skipped: string[], from: Edit[], to: Edit[]): Promise<Plan> {
    const { path } = edit;
    const { text, changes, kept } = await reverseEdit(edit, now);

    const apply = async () => {
      if ((await this.#read(path)) !== now) throw new Error(`${path} was changed again, so nothing was done`);
      const position = from.lastIndexOf(edit);
      if (text === now) {
        from.splice(position, 1);
        return;
      }
      await this.#write(path, text);
      to.push({ path, before: now, after: text });
      from.splice(position);
    };
    return { path, effect: effectOf(now, text), changes, kept, skipped, apply };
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
