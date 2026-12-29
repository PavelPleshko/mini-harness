import { resolve } from 'node:path';
import { Agent } from './agent/agent.ts';
import { formatCall } from './cli/format-call.ts';
import { formatUsage } from './cli/format-usage.ts';
import { Terminal } from './cli/terminal.ts';
import { createSystemPrompt } from './context/system-prompt.ts';
import { ModelService } from './model/model-service.ts';
import { getProviderConfig } from './model/providers.ts';
import { Permissions } from './permissions/permissions.ts';
import { createFileLog } from './shared/utils/log.ts';
import { tools } from './tools/index.ts';

async function main() {
  const { file, log } = createFileLog('logs');
  const config = getProviderConfig(process.env.PROVIDER);
  const apiKey = config.apiKeyName ? process.env[config.apiKeyName] : undefined;
  const project = resolve(process.env.PROJECT ?? 'sample');

  const terminal = new Terminal();
  try {
    const model = new ModelService({
      config,
      apiKey,
      log,
      onRetry: (waitMs) => terminal.showStatus(`The model is busy. Trying again in ${waitMs / 1000}s…`),
    });
    const agent = new Agent(model, {
      project,
      system: await createSystemPrompt(project),
      tools,
      onRequest: () => terminal.showStatus('Thinking…'),
      onText: terminal.write,
      onToolCall: (call) => terminal.writeLine(formatCall(call)),
      permissions: new Permissions(terminal.askPermission),
    });

    const question = process.argv.slice(2).join(' ');
    const answer = (text: string) =>
      terminal.cancellable(async (signal) => {
        const { stop_reason, usage } = await agent.ask(text, signal);
        terminal.writeLine(`[${stop_reason}, ${formatUsage(usage, config.contextWindow)}]\n`);
      });
    if (question) return await answer(question);

    terminal.writeLine(`Chatting with ${config.model} about ${project}`);
    terminal.writeLine(`Ctrl+C cancels a reply, Ctrl+D quits. Log: ${file}\n`);
    for await (const line of terminal.lines()) {
      await answer(line).catch((error) => terminal.writeLine(`${messageOf(error)}\n`));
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
