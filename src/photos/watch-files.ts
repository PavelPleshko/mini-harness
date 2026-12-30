import type { ChangedFile, Photos } from './photos.ts';

export type WatchFiles = <T>(work: () => Promise<T>) => Promise<T>;

type Listeners = { onChanges: (files: ChangedFile[]) => void; onProblem: (reason: string) => void };

export function createFileWatcher(photos: Photos, { onChanges, onProblem }: Listeners): WatchFiles {
  const attempt = async <T>(task: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await task();
    } catch (error) {
      onProblem(error instanceof Error ? error.message : String(error));
      return undefined;
    }
  };

  return async (work) => {
    const before = await attempt(() => photos.take());
    try {
      return await work();
    } finally {
      const changes = before && (await attempt(async () => photos.compare(before, await photos.take())));
      if (changes && changes.length > 0) onChanges(changes);
    }
  };
}
