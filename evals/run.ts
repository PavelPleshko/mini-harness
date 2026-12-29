import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ModelService } from '../src/model/model-service.ts';
import { getProviderConfig } from '../src/model/providers.ts';
import { createFileLog } from '../src/shared/utils/log.ts';
import { runTask, type Outcome } from './run-task.ts';
import { tasks } from './tasks.ts';

const HOME = resolve(import.meta.dirname, '..');
const ENV_FILE = join(HOME, '.env');

const { values } = parseArgs({ options: { runs: { type: 'string', default: '3' }, task: { type: 'string' } } });
const runs = Number(values.runs);
const chosen = tasks.filter((task) => !values.task || task.name === values.task);
if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a whole number, 1 or more');
if (chosen.length === 0) throw new Error(`Unknown task. Choose from: ${tasks.map(({ name }) => name).join(', ')}`);

if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
const config = getProviderConfig(process.env.PROVIDER);
const apiKey = config.apiKeyName ? process.env[config.apiKeyName] : undefined;
const results = join(HOME, 'evals/results', new Date().toISOString().replaceAll(':', '-'));

console.log(`${config.model}, ${chosen.length} tasks, ${runs} runs each\n`);
const outcomes: Outcome[] = [];
for (const task of chosen) {
  const mine: Outcome[] = [];
  for (let run = 1; run <= runs; run++) {
    const { log } = createFileLog(join(results, `${task.name}-${run}`));
    const model = new ModelService({ config, apiKey, log });
    mine.push(await runTask(task, { model, contextWindow: config.contextWindow }));
  }
  outcomes.push(...mine);
  const average = (key: 'seconds' | 'requests') => Math.round(mine.reduce((sum, one) => sum + one[key], 0) / runs);
  console.log(`${score(mine).padEnd(6)} ${task.name.padEnd(20)} ${average('seconds')}s, ${average('requests')} requests`);
  for (const { passed, reason } of mine) if (!passed) console.log(`         ${reason}`);
}
writeFileSync(join(results, 'outcomes.json'), JSON.stringify({ model: config.model, runs, outcomes }, null, 2));
console.log(`\nScore: ${score(outcomes)}\nDetails: ${results}`);

function score(list: Outcome[]): string {
  return `${list.filter(({ passed }) => passed).length}/${list.length}`;
}
