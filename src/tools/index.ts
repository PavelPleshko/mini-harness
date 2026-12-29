import { bash } from './bash.ts';
import { editFile } from './edit-file.ts';
import { listFiles } from './list-files.ts';
import { readFile } from './read-file.ts';
import { searchFiles } from './search-files.ts';
import type { Tool } from './types.ts';

export const tools: Tool[] = [listFiles, searchFiles, readFile, editFile, bash];
