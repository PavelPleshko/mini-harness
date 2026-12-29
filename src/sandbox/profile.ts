import {
  EXAMPLES,
  SECRET_BEGINNINGS,
  SECRET_ENDINGS,
  SECRET_FOLDERS,
  SECRET_NAMES,
} from '../tools/secret-files.ts';

export function createProfile(project: string): string {
  const inProject = `^${escape(project)}/(.*/)?`;
  const secrets = [
    `${inProject}${anyOf(SECRET_NAMES)}$`,
    `${inProject}${anyOf(SECRET_BEGINNINGS)}[^/]*$`,
    `${inProject}[^/]*${anyOf(SECRET_ENDINGS)}$`,
  ];
  const secretFolders = `${inProject}${anyOf(SECRET_FOLDERS)}(/.*)?$`;
  const examples = `${inProject}${anyOf(EXAMPLES)}$`;
  const git = `${inProject}${anyOf(['.git'])}(/.*)?$`;

  return `(version 1)
(allow default)

(deny network*)
(deny mach-lookup)
(deny mach-register)
(deny appleevent-send)
(deny job-creation)
(deny signal)
(allow signal (target same-sandbox))
(deny process-info*)
(allow process-info* (target same-sandbox))

(deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/folders"))
(allow file-read-data (subpath (param "PROJECT")) (subpath (param "TEMP")) (subpath (param "NODE")))

(deny file-write*)
(allow file-write* (subpath (param "PROJECT")) (subpath (param "TEMP")) (literal "/dev/null"))
(deny file-write* ${regex(git)})

(deny file-read-data file-write* ${secrets.map(regex).join(' ')})
(allow file-read-data file-write* ${regex(examples)})
(deny file-read-data file-write* ${regex(secretFolders)})
`;
}

function regex(pattern: string): string {
  return `(regex ${JSON.stringify(pattern)})`;
}

function anyOf(texts: string[]): string {
  return `(${texts.map((text) => ignoreCase(escape(text))).join('|')})`;
}

function escape(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
}

function ignoreCase(pattern: string): string {
  return pattern.replace(/[a-z]/g, (letter) => `[${letter}${letter.toUpperCase()}]`);
}
