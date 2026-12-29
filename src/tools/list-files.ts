import * as fs from 'node:fs/promises';
import { Approval } from '../permissions/permissions.ts';
import { defineTool } from './define-tool.ts';
import { insideProject } from './inside-project.ts';

export const listFiles = defineTool({
  name: 'list_files',
  description: 'List the files and folders directly inside one folder. Folders end with a slash.',
  params: {
    path: { type: 'string', description: 'Folder path from the project root. Use "." for the root.' },
  },
  approval: Approval.NOT_NEEDED,
  async run({ path }, { project }) {
    const entries = await fs.readdir(await insideProject(project, path), { withFileTypes: true });
    return entries
      .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
      .sort()
      .join('\n');
  },
});
