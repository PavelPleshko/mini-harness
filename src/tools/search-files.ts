import * as fs from 'node:fs/promises';
import { join, relative } from 'node:path';
import { Approval } from '../permissions/permissions.ts';
import { defineTool } from './define-tool.ts';
import { findIgnored } from './ignored-files.ts';
import { isSecret } from './secret-files.ts';

const GIT_FOLDER = '.git';
const DEPENDENCIES = 'node_modules';
const MAX_MATCHES = 100;
const MAX_LINE_LENGTH = 200;
const MAX_FILE_SIZE = 1_000_000;
const BETWEEN_ALTERNATIVES = /(?<![|\s])\|(?![|\s])/;
const LOOKS_LIKE_PATTERN = /\\|\.[*+?]|[[^$]/;

type WalkOptions = { includeIgnored: boolean; signal: AbortSignal | undefined };

export const searchFiles = defineTool({
  name: 'search_files',
  description:
    'Find text in all files of the project. Returns file, line number and line for each match. ' +
    'Use it to find where something is defined or used, before reading files. ' +
    'Skips node_modules and the files that Git ignores, such as build results.',
  params: {
    text: { type: 'string', description: 'The exact text to find, not a pattern. "a|b" finds a or b. Upper and lower case matter.' },
    include_ignored: {
      type: 'boolean',
      description: 'Set it to true only if the user asks about node_modules or ignored files',
      optional: true,
    },
  },
  approval: Approval.NOT_NEEDED,
  async run({ text, include_ignored = false }, { project, signal }) {
    if (text === '') throw new Error('text must not be empty');

    const alternatives = text.split(BETWEEN_ALTERNATIVES).filter(Boolean);
    const wanted = alternatives.length > 0 ? alternatives : [text];
    const matches: string[] = [];
    for await (const file of filesIn(project, { includeIgnored: include_ignored, signal })) {
      signal?.throwIfAborted();
      if (isSecret(relative(project, file))) continue;
      for (const [index, line] of (await readLines(file)).entries()) {
        if (!wanted.some((part) => line.includes(part))) continue;
        if (matches.length === MAX_MATCHES) {
          return [...matches, `Only the first ${MAX_MATCHES} matches are shown`].join('\n');
        }
        matches.push(`${relative(project, file)}:${index + 1}: ${line.trim().slice(0, MAX_LINE_LENGTH)}`);
      }
    }
    if (matches.length > 0) return matches.join('\n');
    return LOOKS_LIKE_PATTERN.test(text) ? 'No matches. This tool finds exact text, not patterns.' : 'No matches';
  },
});

async function* filesIn(folder: string, options: WalkOptions, ignored?: Set<string>): AsyncGenerator<string> {
  const { includeIgnored, signal } = options;
  signal?.throwIfAborted();
  const entries = await fs.readdir(folder, { withFileTypes: true });
  const isRepository = entries.some(({ name }) => name === GIT_FOLDER);
  const mustAskGit = !includeIgnored && (!ignored || isRepository);
  const skipped = mustAskGit ? await findIgnored(folder, signal) : ignored;

  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = join(folder, entry.name);
    if (entry.name === GIT_FOLDER || skipped?.has(path)) continue;
    if (entry.name === DEPENDENCIES && !includeIgnored) continue;
    if (entry.isDirectory()) yield* filesIn(path, options, skipped);
    if (entry.isFile()) yield path;
  }
}

async function readLines(file: string): Promise<string[]> {
  if ((await fs.stat(file)).size > MAX_FILE_SIZE) return [];
  const text = await fs.readFile(file, 'utf8');
  return text.includes('\0') ? [] : text.split('\n');
}
