import { once } from 'node:events';
import { createInterface } from 'node:readline/promises';
import { Answer, Approval } from '../permissions/permissions.ts';
import type { Tool } from '../tools/types.ts';

const DIM = '\x1b[2m';
const NORMAL = '\x1b[0m';
const CLEAR_LINE = '\r\x1b[K';

const ANSWERS: Record<string, Answer> = {
  y: Answer.YES,
  yes: Answer.YES,
  a: Answer.ALWAYS,
  always: Answer.ALWAYS,
};

export class Terminal {
  #readline = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
  #lines = this.#readline[Symbol.asyncIterator]();
  #open = true;
  #midLine = false;
  #statusShown = false;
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

  showStatus(text: string) {
    if (!process.stdout.isTTY) return;
    if (this.#midLine) this.write('\n');
    this.#clearStatus();
    process.stdout.write(`${DIM}${text}${NORMAL}`);
    this.#statusShown = true;
  }

  #clearStatus() {
    if (this.#statusShown) process.stdout.write(CLEAR_LINE);
    this.#statusShown = false;
  }

  write = (text: string) => {
    if (!text) return;
    this.#clearStatus();
    process.stdout.write(text.replace(/[^\P{Cc}\n\t]/gu, ''));
    this.#midLine = !text.endsWith('\n');
  };

  writeLine(text: string) {
    if (this.#midLine) this.write('\n');
    this.write(`${text}\n`);
  }

  async *lines() {
    if (this.#open) this.#readline.prompt();
    for await (const line of this.#lines) {
      if (line.trim()) yield line;
      if (this.#open) this.#readline.prompt();
    }
  }

  askPermission = async (tool: Tool, signal?: AbortSignal): Promise<Answer> => {
    const always = tool.approval === Approval.PER_TOOL ? `any ${tool.name}` : 'exactly this';
    return this.#ask(`  Allow? [y]es, [a]lways ${always}, [N]o: `, signal);
  };

  async confirm(question: string, signal?: AbortSignal): Promise<boolean> {
    return (await this.#ask(`${question} [y/N]: `, signal)) === Answer.YES;
  }

  async #ask(question: string, signal?: AbortSignal): Promise<Answer> {
    if (!this.#open) return Answer.NO;
    const answer = this.#readline.question(question, { signal }).catch(() => 'no');
    const typed = await Promise.race([answer, this.#closed]);
    return ANSWERS[typed.trim().toLowerCase()] ?? Answer.NO;
  }

  close() {
    this.#clearStatus();
    this.#readline.close();
  }
}
