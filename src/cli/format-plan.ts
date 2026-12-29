import { Effect, type Plan } from '../undo/edit-history.ts';

const NOTES: Partial<Record<Effect, string>> = {
  [Effect.CREATE]: ' (creates this file)',
  [Effect.DELETE]: ' (deletes this file)',
};

export function formatPlan({ path, effect, changes, kept }: Plan): string {
  const indent = (lines: string[]) => lines.map((line) => `  ${line}`);
  const keptPart = kept.length > 0 ? ['Kept, because you changed this part too:', ...indent(kept)] : [];
  return [`${path}${NOTES[effect] ?? ''}`, ...indent(changes), ...keptPart].join('\n');
}
