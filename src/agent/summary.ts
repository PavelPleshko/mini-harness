import type { Message } from '../model/types.ts';

export const SUMMARY_REQUEST: Message = {
  role: 'user',
  content: `Write a summary of this conversation. It will replace the conversation, so anything you leave out is forgotten. Do not call tools and do not continue the work.

Include:
- what the user asked for, and any wishes or limits they gave
- what was done, with exact file names
- what was found out, with exact names, values and error messages
- what is still left to do`,
};

export function summaryMessage(summary: string, request?: string): Message {
  const start = `The earlier part of this conversation was replaced by this summary:\n\n${summary}`;
  if (request === undefined) return { role: 'user', content: start };
  return { role: 'user', content: `${start}\n\nThe user's current request, word for word:\n\n${request}` };
}
