import type { ChangedFile } from '../snapshots/snapshots.ts';
import type { Step } from './piles.ts';

export function stepOfCommand(command: string, files: ChangedFile[]): Step {
  return {
    command,
    edits: files.flatMap(({ edit }) => edit ?? []),
    cannotUndo: files
      .filter(({ edit }) => !edit)
      .map(({ path }) => `${path} (a link, or only its permissions changed)`),
  };
}
