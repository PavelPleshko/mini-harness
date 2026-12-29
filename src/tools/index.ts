import { bash } from './bash.ts';
import { editFile } from './edit-file.ts';
import { listFiles } from './list-files.ts';
import { readFile } from './read-file.ts';
import type { Tool } from './types.ts';

export const tools: Tool[] = [listFiles, readFile, editFile, bash];
