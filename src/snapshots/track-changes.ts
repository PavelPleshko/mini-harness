import type { ChangedFile, Snapshots } from './snapshots.ts';

export type TrackChanges = <T>(command: string, work: () => Promise<T>) => Promise<T>;

type Listeners = { onChanges: (command: string, files: ChangedFile[]) => void; onProblem: (reason: string) => void };

export function createChangeTracker(snapshots: Snapshots, { onChanges, onProblem }: Listeners): TrackChanges {
  const attempt = async <T>(task: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await task();
    } catch (error) {
      onProblem(error instanceof Error ? error.message : String(error));
      return undefined;
    }
  };

  return async (command, work) => {
    const before = await attempt(() => snapshots.take());
    try {
      return await work();
    } finally {
      const changes = before && (await attempt(async () => snapshots.compare(before, await snapshots.take())));
      if (changes && changes.length > 0) onChanges(command, changes);
    }
  };
}
