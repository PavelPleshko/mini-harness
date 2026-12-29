export interface Tool {
  name: string;
  description: string;
  input_schema: object;
  run(input: unknown): Promise<string>;
}
