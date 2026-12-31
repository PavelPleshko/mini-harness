import { truncate } from '../shared/utils/truncate.ts';
import { Effect, type Plan } from './edit-history.ts';

const MAX_LENGTH = 4000;

export function describeForModel(name: string, { command, files }: Plan): string {
  const start = command === undefined ? `I used /${name}.` : `I used /${name} for the changes of this command: ${command}`;
  const effects = files
    .filter(({ effect }) => effect !== Effect.NOTHING)
    .map(({ path, effect, changes }) => [`Effect on ${path}: ${effect}`, ...(effect === Effect.CHANGE ? changes : [])].join('\n'));
  return truncate([start, ...effects].join('\n'), MAX_LENGTH);
}
