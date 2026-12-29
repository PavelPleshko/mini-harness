import { appendFileSync, mkdirSync } from 'node:fs';

// Appends one JSON object per line, so the file can be read while we run.
export function createFileLog(directory) {
  mkdirSync(directory, { recursive: true });
  const file = `${directory}/${new Date().toISOString().replaceAll(':', '-')}.jsonl`;
  const log = (entry) => appendFileSync(file, JSON.stringify(entry) + '\n');
  return { file, log };
}
