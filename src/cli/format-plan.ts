import { Effect, type Plan } from '../undo/edit-history.ts';

const NOTES: Partial<Record<Effect, string>> = {
  [Effect.CREATE]: ' (creates this file)',
  [Effect.DELETE]: ' (deletes this file)',
};

export function formatPlan({ path, effect, changes, kept, skipped }: Plan): string {
  const skippedPart = [...new Set(skipped)].map((file) => describeSkipped(file, skipped));
  if (effect === Effect.GONE) return skippedPart.join('\n');
  const indent = (lines: string[]) => lines.map((line) => `  ${line}`);
  const keptPart = kept.length > 0 ? ['Kept, because you changed this part too:', ...indent(kept)] : [];
  return [...skippedPart, `${path}${NOTES[effect] ?? ''}`, ...indent(changes), ...keptPart].join('\n');
}

function describeSkipped(file: string, skipped: string[]): string {
  const count = skipped.filter((path) => path === file).length;
  return `${file} was deleted, so ${count === 1 ? '1 edit in it is' : `${count} edits in it are`} skipped`;
}
