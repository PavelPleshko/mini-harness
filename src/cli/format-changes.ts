import type { ChangedFile } from '../snapshots/snapshots.ts';

const MOST_SHOWN = 10;

export function formatChanges(files: ChangedFile[]): string {
  const shown = files.slice(0, MOST_SHOWN).map(({ path, change }) => `    ${change}: ${JSON.stringify(path).slice(1, -1)}`);
  const more = files.length > MOST_SHOWN ? [`    and ${files.length - MOST_SHOWN} more`] : [];
  return ['  Files changed by this command:', ...shown, ...more].join('\n');
}
