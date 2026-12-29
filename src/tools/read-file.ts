import * as fs from 'node:fs/promises';
import { Approval } from '../permissions/permissions.ts';
import { defineTool } from './define-tool.ts';
import { insideProject } from './inside-project.ts';

export const readFile = defineTool({
  name: 'read_file',
  description: 
    'Read a text file from the project. Returns the whole file, with "12|" before line 12. ' +
    'These numbers are not part of the file.',
  params: {
    path: { type: 'string', description: 'Path from the project root, such as src/cart.js' },
  },
  approval: Approval.NOT_NEEDED,
  async run({ path }, { project }) {
    const text = await fs.readFile(await insideProject(project, path), 'utf8');
    return numberLines(text);
  },
});

function numberLines(text: string): string {
  const lines = text.replace(/\n$/, '').split('\n');
  return lines.map((line, index) => `${index + 1}|${line}`).join('\n');
}
