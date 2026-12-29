import type { Approval } from '../permissions/permissions.ts';
import type { Tool, ToolContext } from './types.ts';

type ParamTypes = { string: string; number: number; boolean: boolean };
type Params = Record<string, { type: keyof ParamTypes; description: string }>;
type InputOf<P extends Params> = { [Name in keyof P]: ParamTypes[P[Name]['type']] };

type ToolConfig<P extends Params> = {
  name: string;
  description: string;
  params: P;
  approval: Approval;
  run(input: InputOf<P>, context: ToolContext): Promise<string>;
};

export function defineTool<P extends Params>(config: ToolConfig<P>): Tool {
  const { name, description, params, approval } = config;
  return {
    name,
    description,
    approval,
    input_schema: { type: 'object', properties: params, required: Object.keys(params) },
    async run(input, context) {
      return config.run(checkInput(params, input), context);
    },
  };
}

function checkInput<P extends Params>(params: P, input: unknown): InputOf<P> {
  const values = input as Record<string, unknown> | null;
  for (const [name, { type }] of Object.entries(params)) {
    if (typeof values?.[name] !== type) throw new Error(`"${name}" must be a ${type}`);
  }
  return values as InputOf<P>;
}
