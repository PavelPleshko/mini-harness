import { createInterface } from 'node:readline/promises';
import { Conversation } from './conversation.ts';
import { ModelService, textOf } from './model.ts';
import { getProviderConfig } from './providers.ts';
import { createFileLog } from './log.ts';

async function main() {
  const { file, log } = createFileLog('logs');
  const config = getProviderConfig(process.env.PROVIDER);
  const apiKey = config.apiKeyName ? process.env[config.apiKeyName] : undefined;
  const conversation = new Conversation(new ModelService({ config, apiKey, log }));

  // With a question on the command line, answer it and exit. Otherwise, chat.
  const question = process.argv.slice(2).join(' ');
  if (question) return answer(conversation, question);

  console.log(`Chatting with ${config.model}. Ctrl+D to quit. Log: ${file}\n`);
  await chat(conversation);
}

async function chat(conversation: Conversation) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
  let open = true;
  terminal.on('close', () => (open = false));
  terminal.on('SIGINT', () => process.exit(130)); // Ctrl+C, even while waiting for a reply

  terminal.prompt();
  for await (const line of terminal) {
    if (line.trim()) {
      try {
        await answer(conversation, line);
      } catch (error) {
        printError(error); // one failed turn should not end the chat
      }
    }
    if (open) terminal.prompt();
  }
}

async function answer(conversation: Conversation, question: string) {
  const reply = await conversation.ask(question);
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
