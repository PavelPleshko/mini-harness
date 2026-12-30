import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const MAX_TIME_MS = 30_000;
const MAX_OUTPUT = 200_000_000;
const EXACT_CONTENT = '* -text -filter -ident -working-tree-encoding\n';
const NEVER_NEEDED = 'node_modules/\n';

export class HiddenGit {
  #folder: string;
  #project: string;

  constructor(folder: string, project: string) {
    this.#folder = folder;
    this.#project = project;
  }

  async prepare() {
    if (existsSync(join(this.#folder, 'HEAD'))) return;
    await mkdir(this.#folder, { recursive: true, mode: 0o700 });
    await this.run(['init', '--quiet', '--template=']);
    await mkdir(join(this.#folder, 'info'), { recursive: true });
    await writeFile(join(this.#folder, 'info/attributes'), EXACT_CONTENT);
    await writeFile(join(this.#folder, 'info/exclude'), NEVER_NEEDED);
  }

  async run(args: string[], input = ''): Promise<string> {
    return (await this.runForBytes(args, input)).toString();
  }

  runForBytes(args: string[], input = ''): Promise<Buffer> {
    const options = { encoding: 'buffer' as const, cwd: this.#project, env: this.#environment(), maxBuffer: MAX_OUTPUT, timeout: MAX_TIME_MS };
    return new Promise((resolve, reject) => {
      const child = execFile('git', args, options, (error, stdout, stderr) => {
        if (!error) return resolve(stdout);
        if (error.code === 'ENOENT') return reject(new Error('Git is not installed'));
        if (error.killed) return reject(new Error(`it took longer than ${MAX_TIME_MS / 1000} seconds`));
        reject(new Error(stderr.toString().trim() || error.message));
      });
      child.stdin?.on('error', () => {});
      child.stdin?.end(input);
    });
  }

  #environment(): NodeJS.ProcessEnv {
    const others = Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'));
    return {
      ...Object.fromEntries(others),
      GIT_DIR: this.#folder,
      GIT_WORK_TREE: this.#project,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
    };
  }
}
