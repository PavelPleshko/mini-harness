import { realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { isSecret } from './secret-files.ts';

export async function insideProject(project: string, path: string): Promise<string> {
  const root = await realpath(project);
  const requested = resolve(root, path);
  if (isInside(root, requested)) {
    const actual = await realpath(requested);
    if (isInside(root, actual)) {
      if (isSecret(relative(root, actual))) throw new Error(`"${path}" may hold secrets, so it cannot be opened`);
      return actual;
    }
  }
  throw new Error(`"${path}" is outside the project`);
}

function isInside(folder: string, path: string): boolean {
  const steps = relative(folder, path);
  return steps !== '..' && !steps.startsWith(`..${sep}`) && !isAbsolute(steps);
}
