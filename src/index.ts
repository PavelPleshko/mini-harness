import { createInterface } from 'node:readline/promises';
import { resolve } from 'node:path';
import { Agent } from './agent/agent.ts';
import { ModelService, textOf } from './model/model-service.ts';
import { getProviderConfig } from './model/providers.ts';
import { createFileLog } from './shared/utils/log.ts';
import { createReadFile } from './tools/read-file.ts';

async function main() {
  const { file, log } = createFileLog('logs');
  const config = getProviderConfig(process.env.PROVIDER);
  const apiKey = config.apiKeyName ? process.env[config.apiKeyName] : undefined;
  const project = resolve(process.env.PROJECT ?? 'sample');

  const agent = new Agent(new ModelService({ config, apiKey, log }), {
    tools: [createReadFile(project)],
    onToolCall: (call) => console.log(`→ ${call.name} ${JSON.stringify(call.input)}`),
  });

  // With a question on the command line, answer it and exit. Otherwise, chat.
  const question = process.argv.slice(2).join(' ');
  if (question) return answer(agent, question);

  console.log(`Chatting with ${config.model} about ${project}\nCtrl+D to quit. Log: ${file}\n`);
  await chat(agent);
}

async function chat(agent: Agent) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
  let open = true;
  terminal.on('close', () => (open = false));
  terminal.on('SIGINT', () => process.exit(130)); // Ctrl+C, even while waiting for a reply

  terminal.prompt();
  for await (const line of terminal) {
    if (line.trim()) {
      try {
        await answer(agent, line);
      } catch (error) {
        printError(error); // one failed turn should not end the chat
      }
    }
    if (open) terminal.prompt();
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
