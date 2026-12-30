import type { Approval } from '../permissions/permissions.ts';
import type { WatchFiles } from '../snapshots/watch-files.ts';
import type { Edit } from '../undo/reverse-edit.ts';

export type ToolContext = {
  project: string;
  signal?: AbortSignal | undefined;
  onEdit?: ((edit: Edit) => void) | undefined;
  watchFiles?: WatchFiles | undefined;
};

export interface Tool {
  name: string;
  description: string;
  input_schema: object;
  approval: Approval;
  run(input: unknown, context: ToolContext): Promise<string>;
}
