import { mkdir, writeFile as write } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Approval } from '../permissions/permissions.ts';
import { defineTool } from './define-tool.ts';
import { writableInProject } from './inside-project.ts';

export const writeFile = defineTool({
  name: 'write_file',
  description:
    'Create a new file, and its folders if they are missing. It never replaces a file: use edit_file to change one. ' +
    'Use this instead of creating files with bash, because the user can undo it.',
  params: {
    path: { type: 'string', description: 'Path from the project root' },
    text: { type: 'string', description: 'The whole content of the file' },
  },
  approval: Approval.PER_TOOL,
  async run({ path, text }, { project, onEdit }) {
    const file = await writableInProject(project, path);
    await mkdir(dirname(file), { recursive: true });
    try {
      await write(file, text, { flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      throw new Error(`${path} already exists. Use edit_file to change it`);
    }
    onEdit?.({ path, before: null, after: text });
    return `Created ${path}`;
  },
});
