import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPlan } from '../../src/cli/format-plan.ts';
import { Effect, type FilePlan, type Plan } from '../../src/undo/edit-history.ts';

const file: FilePlan = { path: 'a.js', effect: Effect.CHANGE, changes: ['- new', '+ old'], kept: [] };
const plan: Plan = { files: [file], skipped: [], cannotUndo: [], apply: async () => {} };

test('shows the changes', () => {
  assert.equal(formatPlan(plan), 'a.js\n  - new\n  + old');
});

test('names each deleted file once, before the plan', () => {
  assert.equal(
    formatPlan({ ...plan, skipped: ['b.js', 'c.js', 'b.js'] }),
    'b.js was deleted, so 2 edits in it are skipped\nc.js was deleted, so 1 edit in it is skipped\na.js\n  - new\n  + old',
  );
});

test('shows only the deleted files when nothing else is left', () => {
  assert.equal(formatPlan({ ...plan, files: [], skipped: ['b.js'] }), 'b.js was deleted, so 1 edit in it is skipped');
});

test('shows the command with all its files, and what cannot be undone', () => {
  const created = { ...file, path: 'b.js', effect: Effect.CREATE, changes: ['+ b'] };
  assert.equal(
    formatPlan({ ...plan, command: 'mv x y', files: [file, created], cannotUndo: ['link'] }),
    'link cannot be undone (a link, or only its permissions changed)\nCommand: mv x y\na.js\n  - new\n  + old\nb.js (creates this file)\n  + b',
  );
});

test('shortens long plans', () => {
  const long = { ...file, changes: Array.from({ length: 25 }, (_, index) => `+ ${index}`) };
  const lines = formatPlan({ ...plan, files: Array.from({ length: 22 }, () => long) }).split('\n');
  assert.equal(lines[21], '  … and 5 more lines');
  assert.equal(lines.at(-1), '… and 2 more files');
});
