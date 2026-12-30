import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPlan } from '../../src/cli/format-plan.ts';
import { Effect, type Plan } from '../../src/undo/edit-history.ts';

const plan: Plan = { path: 'a.js', effect: Effect.CHANGE, changes: ['- new', '+ old'], kept: [], skipped: [], apply: async () => {} };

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
  const nothingLeft = { ...plan, effect: Effect.GONE, path: 'b.js', changes: [], skipped: ['b.js'] };
  assert.equal(formatPlan(nothingLeft), 'b.js was deleted, so 1 edit in it is skipped');
});
