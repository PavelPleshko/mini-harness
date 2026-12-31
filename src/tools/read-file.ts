import * as fs from 'node:fs/promises';
import { Approval } from '../permissions/permissions.ts';
import { defineTool } from './define-tool.ts';
import { insideProject } from './inside-project.ts';

const MAX_LENGTH = 19_000;

export const readFile = defineTool({
  name: 'read_file',
  description:
    'Read a text file from the project, with "12|" before line 12. These numbers are not part of the file. ' +
    'In a long file, read only the part you need: find the line with search_files, then use from_line and line_count.',
  params: {
    path: { type: 'string', description: 'Path from the project root, such as src/cart.js' },
    from_line: { type: 'integer', description: 'The first line to read. Leave it out to start at line 1', optional: true },
    line_count: { type: 'integer', description: 'How many lines to read. Leave it out to read to the end', optional: true },
  },
  approval: Approval.NOT_NEEDED,
  async run({ path, from_line = 1, line_count = Infinity }, { project }) {
    if (from_line < 1) throw new Error('from_line must be 1 or more');
    if (line_count < 1) throw new Error('line_count must be 1 or more');

    const text = await fs.readFile(await insideProject(project, path), 'utf8');
    const lines = text.replace(/\n$/, '').split('\n');
    if (from_line > lines.length) throw new Error(`${path} has only ${lines.length} lines`);

    const numbered = lines
      .slice(from_line - 1, from_line - 1 + line_count)
      .map((line, index) => shorten(`${from_line + index}|${line}`));
    const shown = numbered.slice(0, countFitting(numbered));
    const lastLine = from_line + shown.length - 1;
    return [...shown, ...describePart(from_line, lastLine, lines.length)].join('\n');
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

function describePart(first: number, last: number, total: number): string[] {
  if (first === 1 && last === total) return [];
  const more = last < total ? `. To read on, use from_line ${last + 1}` : '';
  return [`[Lines ${first}-${last} of ${total}${more}]`];
}
