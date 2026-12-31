import { mkdir, readdir, readFile, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { writableInProject } from '../tools/inside-project.ts';
import { reverseEdit, type Edit, type FileText } from './reverse-edit.ts';

const AT_ONCE = 10;
const NO_FILE_CODES = ['ENOENT', 'ENOTDIR', 'EISDIR'];

export const Effect = { NOTHING: 'nothing', CHANGE: 'change', CREATE: 'create', DELETE: 'delete' } as const;
export type Effect = (typeof Effect)[keyof typeof Effect];

export type Step = { command?: string; edits: Edit[]; cannotUndo?: string[] };
export type FilePlan = { path: string; effect: Effect; changes: string[]; kept: string[] };
export type Plan = {
  command?: string | undefined;
  files: FilePlan[];
  skipped: string[];
  cannotUndo: string[];
  apply: () => Promise<void>;
};
type Replacement = { edit: Edit; now: FileText; text: FileText; plan: FilePlan };

export class EditHistory {
  #project: string;
  #done: Step[] = [];
  #undone: Step[] = [];

  constructor(project: string) {
    this.#project = project;
  }

  record = (edit: Edit) => this.recordStep({ edits: [edit] });

  recordStep = (step: Step) => {
    this.#done.push(step);
    this.#undone = [];
  };

  planUndo(): Promise<Plan | undefined> {
    return this.#plan(this.#done, this.#undone);
  }

  planRedo(): Promise<Plan | undefined> {
    return this.#plan(this.#undone, this.#done);
  }

  async #plan(from: Step[], to: Step[]): Promise<Plan | undefined> {
    if (from.length === 0) return undefined;
    const skipped: string[] = [];
    const cannotUndo: string[] = [];
    for (const step of from.toReversed()) {
      cannotUndo.push(...(step.cannotUndo ?? []));
      const files = await inGroups(step.edits, async (edit) => ({ edit, now: await this.#read(edit) }));
      const isGone = ({ edit, now }: (typeof files)[number]) => now === null && edit.after !== null;
      skipped.push(...files.filter(isGone).map(({ edit }) => edit.path));

      const usable = files.filter((file) => !isGone(file));
      if (usable.length === 0) continue;
      const replacements = await inGroups(usable, ({ edit, now }) => planFile(edit, now));
      const apply = () => this.#apply(step, replacements, from, to);
      return { command: step.command, files: replacements.map(({ plan }) => plan), skipped, cannotUndo, apply };
    }
    return { files: [], skipped, cannotUndo, apply: async () => {} };
  }

  async #apply(step: Step, all: Replacement[], from: Step[], to: Step[]) {
    for (const { edit, now } of all) {
      if ((await this.#read(edit)) !== now) throw new Error(`${edit.path} was changed again, so nothing was done`);
    }
    const position = from.lastIndexOf(step);
    const needed = all.filter(({ now, text }) => text !== now);
    if (needed.length === 0) {
      from.splice(position, 1);
      return;
    }
    await this.#replaceAll(needed);
    to.push({ ...step, edits: needed.map(({ edit, now, text }) => ({ ...edit, before: now, after: text })) });
    from.splice(position);
  }

  async #replaceAll(replacements: Replacement[]) {
    const deletesFirst = replacements.toSorted((a, b) => Number(b.text === null) - Number(a.text === null));
    const finished: Replacement[] = [];
    try {
      for (const replacement of deletesFirst) {
        await this.#write(replacement.edit, replacement.text);
        finished.push(replacement);
      }
    } catch (error) {
      for (const { edit, now } of finished.reverse()) await this.#write(edit, now);
      throw error;
    }
  }

  async #read({ path, encoding = 'utf8' }: Edit): Promise<FileText> {
    try {
      return await readFile(await writableInProject(this.#project, path), encoding);
    } catch (error) {
      if (NO_FILE_CODES.includes((error as NodeJS.ErrnoException).code ?? '')) return null;
      throw error;
    }
  }

  async #write({ path, encoding = 'utf8', executable = false }: Edit, text: FileText) {
    const file = await writableInProject(this.#project, path);
    if (text === null) return rm(file);
    await mkdir(dirname(file), { recursive: true });
    if ((await stat(file).catch(() => undefined))?.isDirectory()) await removeEmptyFolders(file);
    await writeFile(file, text, { encoding, mode: executable ? 0o777 : 0o666 });
  }
}

async function planFile(edit: Edit, now: FileText): Promise<Replacement> {
  const { text, changes, kept } = await reverseEdit(edit, now);
  return { edit, now, text, plan: { path: edit.path, effect: effectOf(now, text), changes, kept } };
}

function effectOf(now: FileText, text: FileText): Effect {
  if (text === now) return Effect.NOTHING;
  if (now === null) return Effect.CREATE;
  return text === null ? Effect.DELETE : Effect.CHANGE;
}

async function removeEmptyFolders(folder: string) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) await removeEmptyFolders(join(folder, entry.name));
  }
  await rmdir(folder);
}

async function inGroups<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += AT_ONCE) {
    results.push(...(await Promise.all(items.slice(start, start + AT_ONCE).map(work))));
  }
  return results;
}
