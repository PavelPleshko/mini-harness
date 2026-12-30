import { createInterface, cursorTo, moveCursor, type Interface } from 'node:readline';
import { Answer, Approval } from '../permissions/permissions.ts';
import type { Tool } from '../tools/types.ts';

const DIM = '\x1b[2m';
const NORMAL = '\x1b[0m';
const CLEAR_LINE = '\r\x1b[K';
const MARK_PASTES = '\x1b[?2004h';
const STOP_MARKING_PASTES = '\x1b[?2004l';
const PROMPT = '> ';

const ANSWERS: Record<string, Answer> = {
  y: Answer.YES,
  yes: Answer.YES,
  a: Answer.ALWAYS,
  always: Answer.ALWAYS,
};

type Streams = { input?: NodeJS.ReadableStream; output?: NodeJS.WritableStream & { isTTY?: boolean } };

export class Terminal {
  #output: NonNullable<Streams['output']>;
  #readline: Interface;
  #parts: string[] = [];
  #pasting = false;
  #hasPaste = false;
  #hintShown = false;
  #messages: string[] = [];
  #onMessage = () => {};
  #onAnswer: ((typed: string) => void) | undefined;
  #open = true;
  #midLine = false;
  #statusShown = false;
  #work: AbortController | undefined;

  constructor({ input = process.stdin, output = process.stdout }: Streams = {}) {
    this.#output = output;
    this.#readline = createInterface({ input, output, prompt: PROMPT });
    this.#readline.on('line', (line) => this.#receive(line));
    this.#readline.on('close', () => this.#finish());
    this.#readline.on('SIGINT', () => this.#interrupt());
    if (!output.isTTY) return;

    output.write(MARK_PASTES);
    process.once('exit', this.#stopMarkingPastes);
    input.on('keypress', (_, key?: { name?: string }) => {
      if (key?.name === 'paste-start') this.#pasting = this.#hasPaste = true;
      if (key?.name === 'paste-end') this.#endPaste();
    });
  }

  #stopMarkingPastes = () => {
    this.#output.write(STOP_MARKING_PASTES);
  };

  #endPaste() {
    this.#pasting = false;
    const lines = this.#parts.length + (this.#readline.line ? 1 : 0);
    if (this.#parts.length > 0 && !this.#onAnswer && !this.#work) this.#showHint(lines);
  }

  #showHint(lines: number) {
    const { cols } = this.#readline.getCursorPos();
    const hint = `  [${lines} ${lines === 1 ? 'line' : 'lines'} pasted, press Enter to send]`;
    this.#output.write(`\n${DIM}${hint}${NORMAL}`);
    moveCursor(this.#output, 0, -1);
    cursorTo(this.#output, cols);
    this.#hintShown = true;
  }

  #clearHint() {
    if (this.#hintShown) this.#output.write(CLEAR_LINE);
    this.#hintShown = false;
  }

  #receive(line: string) {
    this.#clearHint();
    const continues = !this.#onAnswer && line.endsWith('\\');
    this.#parts.push(continues && !this.#pasting ? line.slice(0, -1) : line);
    if (this.#pasting || continues) {
      if (!this.#onAnswer) this.#readline.setPrompt('');
      return;
    }

    const text = this.#parts.join('\n');
    const pasted = this.#hasPaste;
    this.#parts = [];
    this.#hasPaste = false;
    if (!this.#onAnswer) {
      this.#readline.setPrompt(PROMPT);
      this.#messages.push(text);
      this.#onMessage();
    } else if (pasted) {
      this.writeLine('  Pasted text cannot answer this, so it was ignored. Please type your answer.');
      this.#readline.prompt();
    } else {
      this.#onAnswer(text);
    }
  }

  #finish() {
    this.#open = false;
    if (this.#parts.length > 0) this.#messages.push(this.#parts.join('\n'));
    this.#parts = [];
    this.#onAnswer?.('');
    this.#onMessage();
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
    if (!this.#output.isTTY) return;
    if (this.#midLine) this.write('\n');
    this.#clearStatus();
    this.#output.write(`${DIM}${text}${NORMAL}`);
    this.#statusShown = true;
  }

  #clearStatus() {
    if (this.#statusShown) this.#output.write(CLEAR_LINE);
    this.#statusShown = false;
  }

  write = (text: string) => {
    if (!text) return;
    this.#clearStatus();
    this.#output.write(text.replace(/[^\P{Cc}\n\t]/gu, ''));
    this.#midLine = !text.endsWith('\n');
  };

  writeLine(text: string) {
    if (this.#midLine) this.write('\n');
    this.write(`${text}\n`);
  }

  async *lines() {
    while (true) {
      if (this.#open) this.#readline.prompt();
      while (this.#messages.length === 0) {
        if (!this.#open) return;
        await new Promise<void>((resolve) => (this.#onMessage = resolve));
      }
      const message = this.#messages.shift()!;
      if (message.trim()) yield message;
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
    if (!this.#open || signal?.aborted) return Answer.NO;
    const cancel = () => this.#onAnswer?.('');
    signal?.addEventListener('abort', cancel, { once: true });
    this.#readline.setPrompt(question);
    this.#readline.prompt(true);
    const typed = await new Promise<string>((resolve) => (this.#onAnswer = resolve));
    signal?.removeEventListener('abort', cancel);
    this.#onAnswer = undefined;
    this.#readline.setPrompt(PROMPT);
    return ANSWERS[typed.trim().toLowerCase()] ?? Answer.NO;
  }

  close() {
    this.#clearStatus();
    if (this.#output.isTTY) this.#stopMarkingPastes();
    process.off('exit', this.#stopMarkingPastes);
    this.#readline.close();
  }
}
