import { Effect, type FilePlan, type Plan } from '../undo/edit-history.ts';

const MOST_FILES = 20;
const MOST_LINES = 20;
const NOTES: Partial<Record<Effect, string>> = {
  [Effect.CREATE]: ' (creates this file)',
  [Effect.DELETE]: ' (deletes this file)',
};

export function formatPlan({ command, files, skipped, cannotUndo }: Plan): string {
  return [
    ...[...new Set(skipped)].map((file) => describeSkipped(file, skipped)),
    ...[...new Set(cannotUndo)].map((file) => `${file} cannot be undone (a link, or only its permissions changed)`),
    ...(command === undefined ? [] : [`Command: ${command}`]),
    ...shorten(files.map(formatFile), MOST_FILES, 'files'),
  ].join('\n');
}

function formatFile({ path, effect, changes, kept }: FilePlan): string {
  const lines = (all: string[]) => shorten(all, MOST_LINES, 'lines').map((line) => `  ${line}`);
  const keptPart = kept.length > 0 ? ['Kept, because you changed this part too:', ...lines(kept)] : [];
  return [`${path}${NOTES[effect] ?? ''}`, ...lines(changes), ...keptPart].join('\n');
}

function shorten(items: string[], most: number, name: string): string[] {
  if (items.length <= most) return items;
  return [...items.slice(0, most), `… and ${items.length - most} more ${name}`];
}

function describeSkipped(file: string, skipped: string[]): string {
  const count = skipped.filter((path) => path === file).length;
  return `${file} was deleted, so ${count === 1 ? '1 edit in it is' : `${count} edits in it are`} skipped`;
}
