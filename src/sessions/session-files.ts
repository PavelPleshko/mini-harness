import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Message } from '../model/types.ts';
import { changePiles, NO_STEPS, type Piles } from '../undo/piles.ts';
import { limitSize } from './limit-size.ts';
import { Session, type SessionChange } from './session.ts';

type Entry = { kind: 'start'; project: string } | SessionChange;

export function createSession(folder: string, project: string): Session {
  const time = new Date().toISOString().replaceAll(':', '-');
  const file = join(folder, `${time}-${randomUUID().slice(0, 8)}.jsonl`);
  let started = false;

  return new Session([], (change) => {
    if (!started) {
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      write(file, { kind: 'start', project });
      started = true;
    }
    write(file, change);
  });
}

export function resumeSession(folder: string, project: string): Session | undefined {
  if (!existsSync(folder)) return undefined;
  const names = readdirSync(folder).filter((name) => name.endsWith('.jsonl'));

  for (const name of names.sort().reverse()) {
    const file = join(folder, name);
    const text = readFileSync(file, 'utf8');
    const [start, ...changes] = readEntries(text);
    if (start?.kind !== 'start' || start.project !== project) continue;

    if (!text.endsWith('\n')) appendFileSync(file, '\n');
    const { messages, piles } = replay(changes);
    return new Session(messages, (change) => write(file, change), piles);
  }
  return undefined;
}

function replay(entries: Entry[]): { messages: Message[]; piles: Piles } {
  let messages: Message[] = [];
  let piles = NO_STEPS;
  for (const entry of entries) {
    switch (entry.kind) {
      case 'append':
        messages.push(...entry.messages);
        break;
      case 'replace':
        messages = [...entry.messages];
        break;
      case 'step':
      case 'undo':
      case 'redo':
      case 'forget':
        piles = changePiles(piles, entry);
    }
  }
  return { messages, piles };
}

function readEntries(text: string): Entry[] {
  return text.split('\n').flatMap((line) => {
    try {
      return [JSON.parse(line) as Entry];
    } catch {
      return [];
    }
  });
}

function write(file: string, entry: Entry) {
  const isHistory = 'step' in entry;
  appendFileSync(file, `${JSON.stringify(isHistory ? limitSize(entry) : entry)}\n`, { mode: 0o600 });
}
