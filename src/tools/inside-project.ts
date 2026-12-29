import { isAbsolute, relative, resolve } from 'node:path';

// Does not follow symbolic links yet.
export function insideProject(project: string, path: string): string {
  const full = resolve(project, path);
  const fromProject = relative(project, full);
  if (fromProject.startsWith('..') || isAbsolute(fromProject)) {
    throw new Error(`"${path}" is outside the project`);
  }
  return full;
}
