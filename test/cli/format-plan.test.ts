import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPlan } from '../../src/cli/format-plan.ts';
import { Effect, type FilePlan, type Plan } from '../../src/undo/edit-history.ts';

const file: FilePlan = { path: 'a.js', effect: Effect.CHANGE, changes: ['- new', '+ old'], kept: [] };
const plan: Plan = { files: [file], skipped: [], cannotUndo: [], apply: async () => {} };

test('shows the changes', () => {
  const text = formatPlan(plan);

  assert.equal(text, 'a.js\n  - new\n  + old');
});

test('names each deleted file once, before the plan', () => {
  const withSkipped = { ...plan, skipped: ['b.js', 'c.js', 'b.js'] };

  const text = formatPlan(withSkipped);

  assert.equal(
    text,
    'b.js was deleted, so 2 edits in it are skipped\nc.js was deleted, so 1 edit in it is skipped\na.js\n  - new\n  + old',
  );
});

test('shows only the deleted files when nothing else is left', () => {
  const nothingLeft = { ...plan, files: [], skipped: ['b.js'] };

  const text = formatPlan(nothingLeft);

  assert.equal(text, 'b.js was deleted, so 1 edit in it is skipped');
});

test('shows the command with all its files', () => {
  const created = { ...file, path: 'b.js', effect: Effect.CREATE, changes: ['+ b'] };
  const ofCommand = { ...plan, command: 'mv x y', files: [file, created] };

  const text = formatPlan(ofCommand);

  assert.equal(text, 'Command: mv x y\na.js\n  - new\n  + old\nb.js (creates this file)\n  + b');
});

test('names what cannot be undone', () => {
  const withLink = { ...plan, files: [], cannotUndo: ['link'] };

  const text = formatPlan(withLink);

  assert.equal(text, 'link cannot be undone (a link, or only its permissions changed)');
});

test('shortens long plans', () => {
  const long = { ...file, changes: Array.from({ length: 25 }, (_, index) => `+ ${index}`) };
  const longPlan = { ...plan, files: Array.from({ length: 22 }, () => long) };

  const lines = formatPlan(longPlan).split('\n');

  assert.equal(lines[21], '  … and 5 more lines');
  assert.equal(lines.at(-1), '… and 2 more files');
});
