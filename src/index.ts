import { resolve } from 'node:path';
import { Agent } from './agent/agent.ts';
import { formatCall } from './cli/format-call.ts';
import { Terminal } from './cli/terminal.ts';
import { ModelService, textOf } from './model/model-service.ts';
import { getProviderConfig } from './model/providers.ts';
import { Permissions } from './permissions/permissions.ts';
import { createFileLog } from './shared/utils/log.ts';
import { tools } from './tools/index.ts';

async function main() {
  const { file, log } = createFileLog('logs');
  const config = getProviderConfig(process.env.PROVIDER);
  const apiKey = config.apiKeyName ? process.env[config.apiKeyName] : undefined;
  const project = resolve(process.env.PROJECT ?? 'sample');
  const model = new ModelService({ config, apiKey, log });

  const terminal = new Terminal();
  const agent = new Agent(model, {
    project,
    tools,
    onToolCall: (call) => console.log(formatCall(call)),
    permissions: new Permissions(terminal.askPermission),
  });

  try {
    const question = process.argv.slice(2).join(' ');
    if (question) return await answer(agent, question);

    console.log(`Chatting with ${config.model} about ${project}\nCtrl+D to quit. Log: ${file}\n`);
    for await (const line of terminal.lines()) {
      await answer(agent, line).catch(printError);
    }
  } finally {
    terminal.close();
  }
}

async function answer(agent: Agent, question: string) {
  const reply = await agent.ask(question);
  const { input_tokens, output_tokens } = reply.usage;
  console.log(textOf(reply));
  console.log(`[${reply.stop_reason}, tokens in: ${input_tokens}, out: ${output_tokens}]\n`);
}

function printError(error: unknown) {
  console.error(error instanceof Error ? error.message : error);
}

main().catch((error: unknown) => {
  printError(error);
  process.exitCode = 1;
});
