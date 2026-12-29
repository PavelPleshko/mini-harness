// What the model sees is the name, description and input_schema. Only we see run().
export interface Tool {
  name: string;
  description: string;
  input_schema: object;
  run(input: unknown): Promise<string>;
}
