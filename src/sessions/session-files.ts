import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Message } from '../model/types.ts';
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
    return new Session(replay(changes), (change) => write(file, change));
  }
  return undefined;
}

function replay(entries: Entry[]): Message[] {
  let messages: Message[] = [];
  for (const entry of entries) {
    if (entry.kind === 'append') messages.push(...entry.messages);
    if (entry.kind === 'replace') messages = [...entry.messages];
  }
  return messages;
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
  appendFileSync(file, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
}
