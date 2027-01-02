import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const SETTINGS_FILE = 'mini-harness.json';

export type ProjectSettings = { afterEdit?: string };

export async function readProjectSettings(project: string): Promise<ProjectSettings> {
  const text = await readFile(join(project, SETTINGS_FILE), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return '{}';
    throw error;
  });
  const { afterEdit } = parse(text);
  if (afterEdit === undefined) return {};
  if (typeof afterEdit !== 'string' || !afterEdit.trim()) {
    throw new Error(`"afterEdit" in ${SETTINGS_FILE} must be a command, such as "npm test"`);
  }
  return { afterEdit };
}

function parse(text: string): Record<string, unknown> {
  try {
    return Object(JSON.parse(text));
  } catch {
    throw new Error(`${SETTINGS_FILE} is not valid JSON`);
  }
}
