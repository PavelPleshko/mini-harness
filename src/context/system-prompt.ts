import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { truncate } from '../shared/utils/truncate.ts';

const INSTRUCTIONS_FILE = 'AGENTS.md';
const MAX_INSTRUCTIONS_LENGTH = 10_000;

export async function createSystemPrompt(project: string): Promise<string> {
  const rules = `You are a coding agent. You work in the project folder ${project}.

- Look at the files before you answer or change anything. Do not guess.
- Do only what was asked, with the smallest change that works.
- Before you write new code, look at a nearby file and follow its style.
- After an edit, run the project's tests if it has any.
- If no test covers new code, run it yourself with a few inputs, including unusual ones. "0 tests" does not mean it works.
- If the user declines a tool call, do not try another way to do the same thing. Stop and ask.
- Keep answers short. Say what you did and what you checked.`;

  const instructions = await readInstructions(project);
  if (!instructions) return rules;
  return `${rules}\n\nInstructions for this project, from ${INSTRUCTIONS_FILE}:\n\n${instructions}`;
}

async function readInstructions(project: string): Promise<string> {
  try {
    const text = await readFile(join(project, INSTRUCTIONS_FILE), 'utf8');
    return truncate(text.trim(), MAX_INSTRUCTIONS_LENGTH);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw error;
  }
}
