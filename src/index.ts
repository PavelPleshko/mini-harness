import { ModelService, textOf } from './model.ts';
import { getProviderConfig } from './providers.ts';
import { createFileLog } from './log.ts';

async function main() {
  const prompt = process.argv.slice(2).join(' ');
  if (!prompt) throw new Error('Usage: npm start -- "your question"');

  const { file, log } = createFileLog('logs');
  const config = getProviderConfig(process.env.PROVIDER);
  const apiKey = config.apiKeyName ? process.env[config.apiKeyName] : undefined;
  const model = new ModelService({ config, apiKey, log });

  const reply = await model.send([{ role: 'user', content: prompt }]);

  console.log(textOf(reply));
  console.log(
    `\n[stop: ${reply.stop_reason}, tokens in: ${reply.usage.input_tokens}, ` +
      `out: ${reply.usage.output_tokens}, log: ${file}]`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
