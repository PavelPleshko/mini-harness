import { appendFileSync, mkdirSync } from 'node:fs';

export type LogEntry =
  | { kind: 'request'; body: unknown }
  | { kind: 'response'; status: number; body: unknown };

export type Log = (entry: LogEntry) => void;

// Appends one JSON object per line, so the file can be read while we run.
export function createFileLog(directory: string): { file: string; log: Log } {
  mkdirSync(directory, { recursive: true });
  const file = `${directory}/${new Date().toISOString().replaceAll(':', '-')}.jsonl`;
  const log: Log = (entry) => appendFileSync(file, JSON.stringify(entry) + '\n');
  return { file, log };
}
