import { appendFileSync, mkdirSync } from 'node:fs';

export type LogEntry =
  | { kind: 'request'; body: unknown }
  | { kind: 'response'; status: number; body: unknown };

export type Log = (entry: LogEntry) => void;

export function createFileLog(directory: string): { file: string; log: Log } {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = `${directory}/${new Date().toISOString().replaceAll(':', '-')}.jsonl`;
  const log: Log = (entry) => appendFileSync(file, JSON.stringify(entry) + '\n', { mode: 0o600 });
  return { file, log };
}
