import { readFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import type { Tool } from '../types.ts';

export function createReadFile(root: string): Tool {
  return {
    name: 'read_file',
    description: 'Read a text file from the project. Returns the whole file.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path from the project root, such as src/cart.js' },
      },
      required: ['path'],
    },
    async run(input) {
      const path = (input as { path?: unknown } | null)?.path;
      if (typeof path !== 'string') throw new Error('"path" must be a string');
      return readFile(insideProject(root, path), 'utf8');
    },
  };
}

// Basic check only: it does not follow symbolic links. Step 5 makes this stricter.
function insideProject(root: string, path: string): string {
  const full = resolve(root, path);
  const fromRoot = relative(root, full);
  if (fromRoot.startsWith('..') || isAbsolute(fromRoot)) {
    throw new Error(`"${path}" is outside the project`);
  }
  return full;
}
