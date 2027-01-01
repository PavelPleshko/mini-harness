import type { Approval } from '../permissions/permissions.ts';
import type { Tool, ToolContext } from './types.ts';

type ParamTypes = { string: string; integer: number; number: number; boolean: boolean };
type Param = { type: keyof ParamTypes; description: string; optional?: true };
type Params = Record<string, Param>;
type ValueOf<P extends Param> = ParamTypes[P['type']] | (P extends { optional: true } ? undefined : never);
type InputOf<P extends Params> = { [Name in keyof P]: ValueOf<P[Name]> };

type ToolConfig<P extends Params> = {
  name: string;
  description: string;
  params: P;
  approval: Approval;
  run(input: InputOf<P>, context: ToolContext): Promise<string>;
};

const WHOLE_NUMBER = /^-?\d+$/;

export function defineTool<const P extends Params>(config: ToolConfig<P>): Tool {
  const { name, description, params, approval } = config;
  return {
    name,
    description,
    approval,
    input_schema: createSchema(params),
    async run(input, context) {
      return config.run(checkInput(params, input), context);
    },
  };
}

function createSchema(params: Params): object {
  const entries = Object.entries(params);
  return {
    type: 'object',
    properties: Object.fromEntries(entries.map(([name, { type, description }]) => [name, { type, description }])),
    required: entries.filter(([, { optional }]) => !optional).map(([name]) => name),
  };
}

function checkInput<P extends Params>(params: P, input: unknown): InputOf<P> {
  const values = input as Record<string, unknown> | null;
  const checked = Object.entries(params).map(([name, param]) => [name, checkValue(name, param, values?.[name])]);
  return Object.fromEntries(checked) as InputOf<P>;
}

function checkValue(name: string, { type, optional }: Param, value: unknown): unknown {
  if (optional && (value === undefined || value === null)) return undefined;
  if (type === 'integer') {
    const number = typeof value === 'string' && WHOLE_NUMBER.test(value) ? Number(value) : value;
    if (!Number.isSafeInteger(number)) throw new Error(`"${name}" must be a whole number`);
    return number;
  }
  if (typeof value !== type) throw new Error(`"${name}" must be a ${type}`);
  return value;
}
