import * as fs from 'node:fs/promises';
import { Approval } from '../permissions/permissions.ts';
import { defineTool } from './define-tool.ts';
import { insideProject } from './inside-project.ts';

const MAX_LENGTH = 19_000;
const FIRST_LOOK_LINES = 100;

export const readFile = defineTool({
  name: 'read_file',
  description:
    'Read a text file from the project, with "12|" before line 12. These numbers are not part of the file. ' +
    `Without from_line and line_count, a long file shows only its first ${FIRST_LOOK_LINES} lines. ` +
    'In a long file, read only the part you need: find the line with search_files, then use from_line and line_count.',
  params: {
    path: { type: 'string', description: 'Path from the project root, such as src/cart.js' },
    from_line: { type: 'integer', description: 'The first line to read. Leave it out to start at line 1', optional: true },
    line_count: { type: 'integer', description: 'How many lines to read. Leave it out to read to the end', optional: true },
  },
  approval: Approval.NOT_NEEDED,
  async run({ path, ...part }, { project }) {
    const { from_line = 1, line_count = Infinity } = part;
    if (from_line < 1) throw new Error('from_line must be 1 or more');
    if (line_count < 1) throw new Error('line_count must be 1 or more');

    const text = await fs.readFile(await insideProject(project, path), 'utf8');
    const lines = text.replace(/\n$/, '').split('\n');
    if (from_line > lines.length) throw new Error(`${path} has only ${lines.length} lines`);

    const numbered = lines
      .slice(from_line - 1, from_line - 1 + line_count)
      .map((line, index) => shorten(`${from_line + index}|${line}`));
    const fitting = countFitting(numbered);
    const isFirstLook = part.from_line === undefined && part.line_count === undefined && fitting < lines.length;
    const shown = numbered.slice(0, isFirstLook ? Math.min(fitting, FIRST_LOOK_LINES) : fitting);
    const hint = describePart(from_line, from_line + shown.length - 1, lines.length, isFirstLook);
    return [...shown, ...hint].join('\n');
  },
});

function shorten(line: string): string {
  if (line.length <= MAX_LENGTH) return line;
  return `${line.slice(0, MAX_LENGTH - 100)} [${line.length - MAX_LENGTH + 100} more characters in this line]`;
}

function countFitting(lines: string[]): number {
  let length = 0;
  const tooMuch = lines.findIndex((line) => (length += line.length + 1) > MAX_LENGTH + 1);
  return tooMuch === -1 ? lines.length : tooMuch;
}

function describePart(first: number, last: number, total: number, isFirstLook: boolean): string[] {
  if (first === 1 && last === total) return [];
  const part = `Lines ${first}-${last} of ${total}`;
  if (last === total) return [`[${part}]`];
  const readOn = `use from_line ${last + 1}`;
  return [isFirstLook ? `[${part}. Find what you need with search_files, or ${readOn}]` : `[${part}. To read on, ${readOn}]`];
}
