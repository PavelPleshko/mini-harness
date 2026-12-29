import { ModelService, textOf } from './model.js';
import { getProviderConfig } from './providers.js';
import { createFileLog } from './log.js';

async function main() {
  const prompt = process.argv.slice(2).join(' ');
  if (!prompt) throw new Error('Usage: npm start -- "your question"');

  const { file, log } = createFileLog('logs');
  const config = getProviderConfig(process.env.PROVIDER);
  const model = new ModelService({ config, apiKey: process.env[config.apiKeyName], log });

  const reply = await model.send([{ role: 'user', content: prompt }]);

  console.log(textOf(reply));
  console.log(
    `\n[stop: ${reply.stop_reason}, tokens in: ${reply.usage.input_tokens}, ` +
      `out: ${reply.usage.output_tokens}, log: ${file}]`,
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
