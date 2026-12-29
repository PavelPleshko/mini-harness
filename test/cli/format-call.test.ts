import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatCall } from '../../src/cli/format-call.ts';

const call = (name: string, input: unknown) => ({ type: 'tool_use' as const, id: '1', name, input });

test('shows each input on its own line, with long text indented', () => {
  assert.equal(
    formatCall(call('edit_file', { path: 'a.js', new_text: 'one\ntwo' })),
    '→ edit_file\n    path: a.js\n    new_text: one\n      two',
  );
});

test('makes hidden characters visible, so a command cannot disguise itself', () => {
  assert.equal(
    formatCall(call('bash', { command: 'rm x\r\u001b[2Kls' })),
    '→ bash\n    command: rm x\\x0d\\x1b[2Kls',
  );
});
