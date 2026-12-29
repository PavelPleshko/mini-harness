import { realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isSecret } from './secret-files.ts';

export function insideProject(project: string, path: string): Promise<string> {
  return locate(project, path, realpath);
}

export async function writableInProject(project: string, path: string): Promise<string> {
  const file = await locate(project, path, realpathOfNewFile);
  const steps = relative(await realpath(project), file).toLowerCase().split(sep);
  if (steps.includes('.git')) throw new Error(`"${path}" belongs to Git, so it cannot be changed`);
  return file;
}

async function locate(project: string, path: string, findActual: (path: string) => Promise<string>): Promise<string> {
  const root = await realpath(project);
  const requested = resolve(root, path);
  if (isInside(root, requested)) {
    const actual = await findActual(requested);
    if (isInside(root, actual)) {
      if (isSecret(relative(root, actual))) throw new Error(`"${path}" may hold secrets, so it cannot be opened`);
      return actual;
    }
  }
  throw new Error(`"${path}" is outside the project`);
}

async function realpathOfNewFile(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return join(await realpathOfNewFile(dirname(path)), basename(path));
  }
}

function isInside(folder: string, path: string): boolean {
  const steps = relative(folder, path);
  return steps !== '..' && !steps.startsWith(`..${sep}`) && !isAbsolute(steps);
}
