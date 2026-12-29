#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Agent } from './agent/agent.ts';
import { formatCall } from './cli/format-call.ts';
import { formatUsage } from './cli/format-usage.ts';
import { Terminal } from './cli/terminal.ts';
import { createSystemPrompt } from './context/system-prompt.ts';
import { ModelService } from './model/model-service.ts';
import { getProviderConfig } from './model/providers.ts';
import { Permissions } from './permissions/permissions.ts';
import { createSession, resumeSession } from './sessions/session-files.ts';
import { createFileLog } from './shared/utils/log.ts';
import { tools } from './tools/index.ts';
import { createTaskTool } from './tools/task.ts';

const HOME = resolve(import.meta.dirname, '..');
const ENV_FILE = join(HOME, '.env');
const LOGS_FOLDER = join(HOME, 'logs');
const SESSIONS_FOLDER = join(HOME, 'sessions');

async function main() {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  const { file, log } = createFileLog(LOGS_FOLDER);
  const config = getProviderConfig(process.env.PROVIDER);
  const apiKey = config.apiKeyName ? process.env[config.apiKeyName] : undefined;
  const project = resolve(process.env.PROJECT ?? '.');
  const contextWindow = Number(process.env.CONTEXT_WINDOW) || config.contextWindow;

  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { continue: { type: 'boolean', default: false } },
  });
  const resumed = values.continue ? resumeSession(SESSIONS_FOLDER, project) : undefined;

  const system = await createSystemPrompt(project);

  const terminal = new Terminal();
  try {
    const model = new ModelService({
      config,
      apiKey,
      log,
      onRetry: (waitMs) => terminal.showStatus(`The model is busy. Trying again in ${waitMs / 1000}s…`),
    });
    const onRequest = () => terminal.showStatus('Thinking…');
    const task = createTaskTool({
      model,
      tools,
      system,
      contextWindow,
      onRequest,
      onToolCall: (call) => terminal.writeLine(formatCall(call).replace(/^/gm, '  | ')),
      onFinish: (tokens) => terminal.writeLine(`  | done, its context: ${tokens.toLocaleString('en-US')} tokens`),
    });
    const agent = new Agent(model, {
      project,
      system,
      tools: [...tools, task],
      session: resumed ?? createSession(SESSIONS_FOLDER, project),
      contextWindow,
      onRequest,
      onText: terminal.write,
      onToolCall: (call) => terminal.writeLine(formatCall(call)),
      onSummary: (summary) => terminal.writeLine(`--- Summary, replaces the chat so far ---\n${summary}\n---`),
      permissions: new Permissions(terminal.askPermission),
    });

    const question = positionals.join(' ');
    const answer = (text: string) =>
      terminal.cancellable(async (signal) => {
        const { stop_reason, usage } = await agent.ask(text, signal);
        terminal.writeLine(`[${stop_reason}, ${formatUsage(usage, contextWindow)}]\n`);
      });
    if (values.continue) {
      terminal.writeLine(
        resumed ? `Resumed a chat with ${resumed.messages.length} messages` : 'No saved chat, starting a new one',
      );
    }
    if (question) return await answer(question);

    terminal.writeLine(`Chatting with ${config.model} about ${project}`);
    terminal.writeLine(`/compact summarizes the chat, Ctrl+C cancels a reply, Ctrl+D quits. Log: ${file}\n`);
    for await (const line of terminal.lines()) {
      const work = line.trim() === '/compact' ? terminal.cancellable((signal) => agent.summarize(signal)) : answer(line);
      await work.catch((error) => terminal.writeLine(`${messageOf(error)}\n`));
    }
  } finally {
    terminal.close();
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

main().catch((error: unknown) => {
  console.error(messageOf(error));
  process.exitCode = 1;
});
