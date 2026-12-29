export class SilenceLimit {
  #limitMs: number;
  #reason: Error;
  #work = new AbortController();
  #timer: NodeJS.Timeout | undefined;
  signal: AbortSignal;

  constructor(limitMs: number, name: string, cancelled?: AbortSignal) {
    this.#limitMs = limitMs;
    this.#reason = new Error(`${name} sent nothing for ${limitMs / 1000} seconds, so I stopped waiting`);
    this.signal = cancelled ? AbortSignal.any([cancelled, this.#work.signal]) : this.#work.signal;
    this.restart();
  }

  restart() {
    this.stop();
    this.#timer = setTimeout(() => this.#work.abort(this.#reason), this.#limitMs);
  }

  stop() {
    clearTimeout(this.#timer);
  }

  async *watch<T>(events: AsyncIterable<T>): AsyncGenerator<T> {
    for await (const event of events) {
      this.restart();
      yield event;
    }
  }
}
