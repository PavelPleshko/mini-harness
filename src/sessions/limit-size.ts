import type { HistoryChange } from '../undo/piles.ts';

const MAX_SIZE = 10_000_000;

export function limitSize(change: HistoryChange): HistoryChange {
  if (change.kind === 'forget') return change;
  const { step } = change;
  const size = step.edits.reduce((sum, { before, after }) => sum + (before?.length ?? 0) + (after?.length ?? 0), 0);
  if (size <= MAX_SIZE) return change;

  const name = step.command ?? step.edits[0]!.path;
  const tooBig = `${name} (too big to keep after you quit)`;
  return { ...change, step: { ...step, edits: [], cannotUndo: [...(step.cannotUndo ?? []), tooBig] } };
}
