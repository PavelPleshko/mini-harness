import type { Message } from '../model/types.ts';
import { NO_STEPS, type HistoryChange, type Piles } from '../undo/piles.ts';

export type SessionChange = { kind: 'append' | 'replace'; messages: Message[] } | HistoryChange;
type Save = (change: SessionChange) => void;

export class Session {
  readonly resumedPiles: Piles;
  #messages: Message[];
  #save: Save;

  constructor(messages: Message[] = [], save: Save = () => {}, resumedPiles = NO_STEPS) {
    this.#messages = [...messages];
    this.#save = save;
    this.resumedPiles = resumedPiles;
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

  saveHistory(change: HistoryChange) {
    this.#save(change);
  }
}
