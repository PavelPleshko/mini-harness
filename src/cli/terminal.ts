import { once } from 'node:events';
import { createInterface } from 'node:readline/promises';
import { Answer, Approval } from '../permissions/permissions.ts';
import type { Tool } from '../tools/types.ts';

const ANSWERS: Record<string, Answer> = {
  y: Answer.YES,
  yes: Answer.YES,
  a: Answer.ALWAYS,
  always: Answer.ALWAYS,
};

export class Terminal {
  #readline = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
  #open = true;
  #midLine = false;
  #work: AbortController | undefined;
  #closed = once(this.#readline, 'close').then(() => 'no');

  constructor() {
    this.#readline.on('close', () => (this.#open = false));
    this.#readline.on('SIGINT', () => this.#interrupt());
  }

  #interrupt() {
    if (!this.#work || this.#work.signal.aborted) process.exit(130);
    this.#work.abort(new Error('Cancelled'));
  }

  async cancellable(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    this.#work = new AbortController();
    try {
      await work(this.#work.signal);
    } finally {
      this.#work = undefined;
    }
  }

  write = (text: string) => {
    if (!text) return;
    process.stdout.write(text.replace(/[^\P{Cc}\n\t]/gu, ''));
    this.#midLine = !text.endsWith('\n');
  };

  writeLine(text: string) {
    if (this.#midLine) this.write('\n');
    this.write(`${text}\n`);
  }

  async *lines() {
    this.#readline.prompt();
    for await (const line of this.#readline) {
      if (line.trim()) yield line;
      if (this.#open) this.#readline.prompt();
    }
  }

  askPermission = async (tool: Tool, signal?: AbortSignal): Promise<Answer> => {
    if (!this.#open) return Answer.NO;
    const always = tool.approval === Approval.PER_TOOL ? `any ${tool.name}` : 'exactly this';
    const question = this.#readline
      .question(`  Allow? [y]es, [a]lways ${always}, [N]o: `, { signal })
      .catch(() => 'no');
    const typed = await Promise.race([question, this.#closed]);
    return ANSWERS[typed.trim().toLowerCase()] ?? Answer.NO;
  };

  close() {
    this.#readline.close();
  }
}
