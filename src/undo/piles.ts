import type { Edit } from './reverse-edit.ts';

export type Step = { command?: string; edits: Edit[]; cannotUndo?: string[] };
export type Piles = { done: Step[]; undone: Step[] };
export type HistoryChange =
  | { kind: 'step'; step: Step }
  | { kind: 'undo' | 'redo'; keep: number; step: Step }
  | { kind: 'forget'; pile: keyof Piles; position: number };

export const NO_STEPS: Piles = { done: [], undone: [] };

export function changePiles({ done, undone }: Piles, change: HistoryChange): Piles {
  switch (change.kind) {
    case 'step':
      return { done: [...done, change.step], undone: [] };
    case 'undo':
      return { done: done.slice(0, change.keep), undone: [...undone, change.step] };
    case 'redo':
      return { done: [...done, change.step], undone: undone.slice(0, change.keep) };
    case 'forget': {
      const without = (pile: Step[]) => pile.toSpliced(change.position, 1);
      return change.pile === 'done' ? { done: without(done), undone } : { done, undone: without(undone) };
    }
  }
}
