// Remembers the conversation. The model does not, so we resend all of it every turn.

import type { Message, Model, Reply } from './types.ts';

export class Conversation {
  #model: Model;
  #messages: Message[] = [];

  constructor(model: Model) {
    this.#model = model;
  }

  async ask(text: string): Promise<Reply> {
    const messages: Message[] = [...this.#messages, { role: 'user', content: text }];

    const reply = await this.#model.send(messages);

    // Saved only after a reply arrives. If send() throws, the history is unchanged.
    // We keep every block, thinking included, because the model expects its own replies back.
    this.#messages = [...messages, { role: 'assistant', content: reply.content }];
    return reply;
  }
}
