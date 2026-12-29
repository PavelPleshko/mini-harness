import { once } from 'node:events';
import { createInterface } from 'node:readline/promises';

export class Terminal {
  #readline = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
  #open = true;
  #closed = once(this.#readline, 'close').then(() => 'no');

  constructor() {
    this.#readline.on('close', () => (this.#open = false));
    this.#readline.on('SIGINT', () => process.exit(130));
  }

  async *lines() {
    this.#readline.prompt();
    for await (const line of this.#readline) {
      if (line.trim()) yield line;
      if (this.#open) this.#readline.prompt();
    }
  }

  async confirm(question: string): Promise<boolean> {
    if (!this.#open) return false;
    const answer = await Promise.race([this.#readline.question(`${question} [y/N] `), this.#closed]);
    return ['y', 'yes'].includes(answer.trim().toLowerCase());
  }

  close() {
    this.#readline.close();
  }
}
