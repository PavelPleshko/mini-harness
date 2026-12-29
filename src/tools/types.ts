export type ToolContext = { project: string };

export interface Tool {
  name: string;
  description: string;
  input_schema: object;
  needsApproval: boolean;
  run(input: unknown, context: ToolContext): Promise<string>;
}
