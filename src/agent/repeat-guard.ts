import type { ToolUseBlock } from '../model/types.ts';

const WARN_AT = 3;
const STOP_AT = 5;

export const Repeat = { FINE: 'fine', WARN: 'warn', STOP: 'stop' } as const;
export type Repeat = (typeof Repeat)[keyof typeof Repeat];

export class RepeatGuard {
  #known = new Set<string>();
  #counts = new Map<string, number>();

  check({ name, input }: ToolUseBlock, canChangeThings: boolean): Repeat {
    const call = JSON.stringify([name, input]);
    if (canChangeThings && !this.#known.has(call)) this.#counts.clear();
    this.#known.add(call);

    const count = (this.#counts.get(call) ?? 0) + 1;
    this.#counts.set(call, count);
    if (count >= STOP_AT) return Repeat.STOP;
    return count >= WARN_AT ? Repeat.WARN : Repeat.FINE;
  }

  forget() {
    this.#counts.clear();
  }
}
