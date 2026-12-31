import { mkdir, readdir, readFile, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { writableInProject } from '../tools/inside-project.ts';
import { changePiles, NO_STEPS, type HistoryChange, type Piles, type Step } from './piles.ts';
import { reverseEdit, type Edit, type FileText } from './reverse-edit.ts';

const AT_ONCE = 10;
const PILES = { undo: 'done', redo: 'undone' } as const;
const NO_FILE_CODES = ['ENOENT', 'ENOTDIR', 'EISDIR'];

export const Effect = { NOTHING: 'nothing', CHANGE: 'change', CREATE: 'create', DELETE: 'delete' } as const;
export type Effect = (typeof Effect)[keyof typeof Effect];

export type FilePlan = { path: string; effect: Effect; changes: string[]; kept: string[] };
export type Plan = {
  command?: string | undefined;
  files: FilePlan[];
  skipped: string[];
  cannotUndo: string[];
  apply: () => Promise<void>;
};
type Direction = 'undo' | 'redo';
type Replacement = { edit: Edit; now: FileText; text: FileText; plan: FilePlan };

export class EditHistory {
  #project: string;
  #piles: Piles;
  #save: (change: HistoryChange) => void;

  constructor(project: string, piles = NO_STEPS, save: (change: HistoryChange) => void = () => {}) {
    this.#project = project;
    this.#piles = piles;
    this.#save = save;
  }

  record = (edit: Edit) => this.recordStep({ edits: [edit] });

  recordStep = (step: Step) => this.#change({ kind: 'step', step });

  planUndo(): Promise<Plan | undefined> {
    return this.#plan('undo');
  }

  planRedo(): Promise<Plan | undefined> {
    return this.#plan('redo');
  }

  #change(change: HistoryChange) {
    this.#piles = changePiles(this.#piles, change);
    this.#save(change);
  }

  async #plan(direction: Direction): Promise<Plan | undefined> {
    const from = this.#piles[PILES[direction]];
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
      const apply = () => this.#apply(step, replacements, direction);
      return { command: step.command, files: replacements.map(({ plan }) => plan), skipped, cannotUndo, apply };
    }
    return { files: [], skipped, cannotUndo, apply: async () => {} };
  }

  async #apply(step: Step, all: Replacement[], direction: Direction) {
    for (const { edit, now } of all) {
      if ((await this.#read(edit)) !== now) throw new Error(`${edit.path} was changed again, so nothing was done`);
    }
    const pile = PILES[direction];
    const position = this.#piles[pile].lastIndexOf(step);
    const needed = all.filter(({ now, text }) => text !== now);
    if (needed.length === 0) return this.#change({ kind: 'forget', pile, position });
    await this.#replaceAll(needed);
    const edits = needed.map(({ edit, now, text }) => ({ ...edit, before: now, after: text }));
    this.#change({ kind: direction, keep: position, step: { ...step, edits } });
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
