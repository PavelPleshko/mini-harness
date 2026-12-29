import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Answer, Approval, Permissions } from '../../src/permissions/permissions.ts';
import { defineTool } from '../../src/tools/define-tool.ts';

const toolWith = (approval: Approval) =>
  defineTool({ name: 'tool', description: '', params: {}, approval, run: async () => '' });

function answering(...answers: Answer[]) {
  let asked = 0;
  const permissions = new Permissions(async () => answers[asked++] ?? Answer.NO);
  return { permissions, timesAsked: () => asked };
}

test('does not ask about safe tools', async () => {
  const { permissions, timesAsked } = answering();
  assert.equal(await permissions.allows(toolWith(Approval.NOT_NEEDED), {}), true);
  assert.equal(timesAsked(), 0);
});

test('"yes" counts once', async () => {
  const { permissions, timesAsked } = answering(Answer.YES, Answer.NO);
  const tool = toolWith(Approval.PER_TOOL);
  assert.equal(await permissions.allows(tool, {}), true);
  assert.equal(await permissions.allows(tool, {}), false);
  assert.equal(timesAsked(), 2);
});

test('"always" covers every later use of a per-tool permission', async () => {
  const { permissions, timesAsked } = answering(Answer.ALWAYS);
  const tool = toolWith(Approval.PER_TOOL);
  assert.equal(await permissions.allows(tool, { path: 'a' }), true);
  assert.equal(await permissions.allows(tool, { path: 'b' }), true);
  assert.equal(timesAsked(), 1);
});

test('"always" covers only the same input of a per-input permission', async () => {
  const { permissions, timesAsked } = answering(Answer.ALWAYS, Answer.NO);
  const tool = toolWith(Approval.PER_INPUT);
  assert.equal(await permissions.allows(tool, { command: 'npm test' }), true);
  assert.equal(await permissions.allows(tool, { command: 'npm test' }), true);
  assert.equal(await permissions.allows(tool, { command: 'npm test; rm x' }), false);
  assert.equal(timesAsked(), 2);
});

test('says no when there is nobody to ask', async () => {
  assert.equal(await new Permissions().allows(toolWith(Approval.PER_TOOL), {}), false);
});
