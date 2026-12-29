import * as fs from 'node:fs/promises';
import { join, relative } from 'node:path';
import { Approval } from '../permissions/permissions.ts';
import { defineTool } from './define-tool.ts';

const SKIPPED_FOLDERS = ['node_modules', '.git'];
const MAX_MATCHES = 100;
const MAX_LINE_LENGTH = 200;
const MAX_FILE_SIZE = 1_000_000;

export const searchFiles = defineTool({
  name: 'search_files',
  description:
    'Find text in all files of the project. Returns file, line number and line for each match. ' +
    'Use it to find where something is defined or used, before reading files.',
  params: {
    text: { type: 'string', description: 'The exact text to find. Upper and lower case matter.' },
  },
  approval: Approval.NOT_NEEDED,
  async run({ text }, { project, signal }) {
    if (text === '') throw new Error('text must not be empty');

    const matches: string[] = [];
    for await (const file of filesIn(project)) {
      signal?.throwIfAborted();
      for (const [index, line] of (await readLines(file)).entries()) {
        if (!line.includes(text)) continue;
        if (matches.length === MAX_MATCHES) {
          return [...matches, `Only the first ${MAX_MATCHES} matches are shown`].join('\n');
        }
        matches.push(`${relative(project, file)}:${index + 1}: ${line.trim().slice(0, MAX_LINE_LENGTH)}`);
      }
    }
    return matches.join('\n') || 'No matches';
  },
});

async function* filesIn(folder: string): AsyncGenerator<string> {
  const entries = await fs.readdir(folder, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = join(folder, entry.name);
    if (entry.isDirectory() && !SKIPPED_FOLDERS.includes(entry.name)) yield* filesIn(path);
    if (entry.isFile()) yield path;
  }
}

async function readLines(file: string): Promise<string[]> {
  if ((await fs.stat(file)).size > MAX_FILE_SIZE) return [];
  const text = await fs.readFile(file, 'utf8');
  return text.includes('\0') ? [] : text.split('\n');
}
