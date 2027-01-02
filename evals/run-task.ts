import { AssertionError } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { createCodingAgent } from '../src/agent/coding-agent.ts';
import type { Model } from '../src/model/types.ts';
import { createAfterEdit } from '../src/hooks/after-edit.ts';
import { Answer, Permissions } from '../src/permissions/permissions.ts';
import { withoutGitVariables } from '../src/shared/utils/without-git-variables.ts';
import { bash } from '../src/tools/bash.ts';
import type { EvalTask, Files } from './types.ts';

export type Outcome = { task: string; passed: boolean; reason: string; seconds: number; requests: number; tools: string[] };
type Options = { model: Model; contextWindow: number; timeLimitMs?: number };

const BROKEN_SETUP = /^(Cannot reach|Model API error)/;

export async function runTask(task: EvalTask, options: Options): Promise<Outcome> {
  const { model, contextWindow, timeLimitMs = 120_000 } = options;
  const start = Date.now();
  let requests = 0;
  const tools: string[] = [];

  return inTemporaryProject(task.files, async (project) => {
    if (task.usesGit) execFileSync('git', ['init', '--quiet'], { cwd: project, env: withoutGitVariables(process.env) });
    const agent = await createCodingAgent({
      model,
      project,
      contextWindow,
      afterEdit: task.afterEdit ? createAfterEdit({ command: task.afterEdit, project, isAllowed: async () => true }) : undefined,
      permissions: new Permissions(async () => Answer.YES),
      onRequest: () => requests++,
      onToolCall: (call) => tools.push(call.name),
      onSubagentToolCall: (call) => tools.push(`task/${call.name}`),
    });
    const finish = (reason = '') => {
      const seconds = Math.round((Date.now() - start) / 1000);
      return { task: task.name, passed: reason === '', reason, seconds, requests, tools };
    };

    let answer: string;
    try {
      const reply = await agent.ask(task.prompt, AbortSignal.timeout(timeLimitMs));
      answer = reply.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (BROKEN_SETUP.test(message)) throw error;
      return finish(message);
    }
    return finish(await findProblem(task, project, answer));
  });
}

export async function findProblem(task: EvalTask, project: string, answer: string): Promise<string> {
  const files = await readFiles(project);
  try {
    await task.check({ answer, files, run: (script) => runScript(script, project) });
    return '';
  } catch (error) {
    if (error instanceof AssertionError) return explain(error);
    throw error;
  }
}

function explain({ generatedMessage, message, expected, actual }: AssertionError): string {
  const text = generatedMessage ? `expected ${expected instanceof RegExp ? expected : JSON.stringify(expected)}, got ${JSON.stringify(actual)}` : message;
  return text.replace(/\s+/g, ' ').slice(0, 200);
}

export async function inTemporaryProject<T>(files: Files, work: (project: string) => Promise<T>): Promise<T> {
  const project = await realpath(await mkdtemp(join(tmpdir(), 'mini-eval-')));
  try {
    await writeFiles(project, files);
    return await work(project);
  } finally {
    await rm(project, { recursive: true, force: true });
  }
}

export async function writeFiles(project: string, files: Files) {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(project, path)), { recursive: true });
    await writeFile(join(project, path), text);
  }
}

async function readFiles(project: string): Promise<Files> {
  const entries = await readdir(project, { recursive: true, withFileTypes: true });
  const paths = entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
  return Object.fromEntries(
    await Promise.all(paths.map(async (path) => [relative(project, path), await readFile(path, 'utf8')] as const)),
  );
}

async function runScript(script: string, project: string): Promise<string> {
  const quoted = `'${script.replaceAll("'", `'\\''`)}'`;
  const output = await bash.run({ command: `node --input-type=module -e ${quoted}` }, { project });
  if (!output.startsWith('exit code 0\n')) return output.match(/^\w*Error( \[\w+\])?: .*/m)?.[0] ?? output;
  return output.replace('exit code 0\n', '').trimEnd();
}
