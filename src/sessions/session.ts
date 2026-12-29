import type { Message } from '../model/types.ts';

export type SessionChange = { kind: 'append' | 'replace'; messages: Message[] };

export class Session {
  #messages: Message[];
  #save: (change: SessionChange) => void;

  constructor(messages: Message[] = [], save: (change: SessionChange) => void = () => {}) {
    this.#messages = [...messages];
    this.#save = save;
  }

  get messages(): readonly Message[] {
    return this.#messages;
  }

  append(messages: Message[]) {
    this.#save({ kind: 'append', messages });
    this.#messages = [...this.#messages, ...messages];
  }

  replace(messages: Message[]) {
    this.#save({ kind: 'replace', messages });
    this.#messages = [...messages];
  }
}
