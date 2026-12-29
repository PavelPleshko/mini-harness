import * as fs from 'node:fs/promises';
import { defineTool } from './define-tool.ts';
import { insideProject } from './inside-project.ts';

export const readFile = defineTool({
  name: 'read_file',
  description: 'Read a text file from the project. Returns the whole file.',
  params: {
    path: { type: 'string', description: 'Path from the project root, such as src/cart.js' },
  },
  run: ({ path }, { project }) => fs.readFile(insideProject(project, path), 'utf8'),
});
