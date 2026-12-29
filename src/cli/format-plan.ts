import type { Plan } from '../undo/edit-history.ts';

export function formatPlan({ path, changes, kept }: Plan): string {
  const indent = (lines: string[]) => lines.map((line) => `  ${line}`);
  const keptPart = kept.length > 0 ? ['Kept, because you changed this part too:', ...indent(kept)] : [];
  return [path, ...indent(changes), ...keptPart].join('\n');
}
