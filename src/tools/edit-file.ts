import * as fs from 'node:fs/promises';
import { Approval } from '../permissions/permissions.ts';
import { defineTool } from './define-tool.ts';
import { writableInProject } from './inside-project.ts';

export const editFile = defineTool({
  name: 'edit_file',
  description:
    'Replace text in an existing file. old_text must match the file exactly and appear only once, ' +
    'so read the file first and include enough surrounding text.',
  params: {
    path: { type: 'string', description: 'Path from the project root' },
    old_text: { type: 'string', description: 'The exact text to replace, without line numbers' },
    new_text: { type: 'string', description: 'The text to put in its place, without line numbers' },
  },
  approval: Approval.PER_TOOL,
  async run({ path, old_text, new_text }, { project, onEdit }) {
    if (old_text === '') throw new Error('old_text must not be empty');

    const file = await writableInProject(project, path);
    const before = await fs.readFile(file, 'utf8');
    const matches = before.split(old_text).length - 1;
    if (matches !== 1) throw new Error(`old_text was found ${matches} times in ${path}, expected 1`);

    const after = before.replace(old_text, () => new_text);
    await fs.writeFile(file, after);
    onEdit?.({ path, before, after });
    return `Edited ${path}`;
  },
});
