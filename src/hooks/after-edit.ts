import { runInSandbox } from '../sandbox/run-in-sandbox.ts';
import { truncate } from '../shared/utils/truncate.ts';
import type { TrackChanges } from '../snapshots/track-changes.ts';

const MAX_OUTPUT = 4_000;
const PASSED = 'exit code 0';

export type AfterEdit = (signal?: AbortSignal) => Promise<string>;

type Options = {
  command: string;
  project: string;
  isAllowed: (command: string, signal?: AbortSignal) => Promise<boolean>;
  onResult?: (summary: string) => void;
  trackChanges?: TrackChanges;
};

export function createAfterEdit({ command, project, isAllowed, onResult = () => {}, trackChanges }: Options): AfterEdit {
  let allowed: boolean | undefined;

  return async (signal) => {
    const answer = allowed ?? (await isAllowed(command, signal));
    if (signal?.aborted) return '';
    allowed = answer;
    if (!allowed) return '';
    try {
      const { outcome, output } = await runInSandbox(command, { project, signal, trackChanges });
      if (signal?.aborted) {
        onResult('cancelled');
        return '';
      }
      const passed = outcome === PASSED;
      onResult(passed ? 'passed' : `failed, ${outcome}`);
      if (passed) return `"${command}" ran by itself after this edit and passed.`;
      return (
        `"${command}" ran by itself after this edit and failed (${outcome}). ` +
        `That is normal in the middle of a bigger change, but before you finish, fix the code that your change broke.\n${truncate(output.trim(), MAX_OUTPUT)}`
      );
    } catch (error) {
      onResult(`could not run: ${error instanceof Error ? error.message : String(error)}`);
      return '';
    }
  };
}
