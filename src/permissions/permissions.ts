import type { Tool } from '../tools/types.ts';

export const Approval = {
  NOT_NEEDED: 'not_needed',
  PER_TOOL: 'per_tool',
  PER_INPUT: 'per_input',
} as const;
export type Approval = (typeof Approval)[keyof typeof Approval];

export const Answer = {
  YES: 'yes',
  ALWAYS: 'always',
  NO: 'no',
} as const;
export type Answer = (typeof Answer)[keyof typeof Answer];

export type AskUser = (tool: Tool, signal?: AbortSignal) => Promise<Answer>;

export class Permissions {
  #askUser: AskUser;
  #alwaysAllowed = new Set<string>();

  constructor(askUser: AskUser = async () => Answer.NO) {
    this.#askUser = askUser;
  }

  async allows(tool: Tool, input: unknown, signal?: AbortSignal): Promise<boolean> {
    if (tool.approval === Approval.NOT_NEEDED) return true;

    const rule = tool.approval === Approval.PER_TOOL ? tool.name : `${tool.name} ${JSON.stringify(input)}`;
    if (this.#alwaysAllowed.has(rule)) return true;

    const answer = await this.#askUser(tool, signal);
    if (answer === Answer.ALWAYS) this.#alwaysAllowed.add(rule);
    return answer === Answer.YES || answer === Answer.ALWAYS;
  }
}
