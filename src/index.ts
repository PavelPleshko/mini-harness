#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createCodingAgent } from './agent/coding-agent.ts';
import { formatCall } from './cli/format-call.ts';
import { formatChanges } from './cli/format-changes.ts';
import { formatPlan } from './cli/format-plan.ts';
import { formatUsage } from './cli/format-usage.ts';
import { Terminal } from './cli/terminal.ts';
import { createAfterEdit } from './hooks/after-edit.ts';
import { ModelService } from './model/model-service.ts';
import { getProviderConfig } from './model/providers.ts';
import { Permissions } from './permissions/permissions.ts';
import { deleteOldSnapshots } from './snapshots/delete-old-snapshots.ts';
import { Snapshots } from './snapshots/snapshots.ts';
import { createChangeTracker } from './snapshots/track-changes.ts';
import { readProjectSettings, SETTINGS_FILE } from './settings/project-settings.ts';
import { createSession, resumeSession } from './sessions/session-files.ts';
import { createFileLog } from './shared/utils/log.ts';
import { tidyFolder } from './shared/utils/tidy-folder.ts';
import { describeForModel } from './undo/describe-for-model.ts';
import { stepOfCommand } from './undo/step-of-command.ts';
import { EditHistory, Effect, type Plan } from './undo/edit-history.ts';

const HOME = resolve(import.meta.dirname, '..');
const ENV_FILE = join(HOME, '.env');
const LOGS_FOLDER = join(HOME, 'logs');
const SESSIONS_FOLDER = join(HOME, 'sessions');
const SNAPSHOTS_FOLDER = join(homedir(), '.mini-harness', 'snapshots');
const KEEP_LOGS_DAYS = 14;
const KEEP_SNAPSHOTS_DAYS = 14;
const KEEP_CHATS_DAYS = 90;

async function main() {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  await tidyUp();
  const { file, log } = createFileLog(LOGS_FOLDER);
  const config = getProviderConfig(process.env.PROVIDER);
  const apiKey = config.apiKeyName ? process.env[config.apiKeyName] : undefined;
  const project = resolve(process.env.PROJECT ?? '.');
  const { afterEdit } = await readProjectSettings(project);
  const contextWindow = Number(process.env.CONTEXT_WINDOW) || config.contextWindow;

  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { continue: { type: 'boolean', default: false } },
  });
  const resumed = values.continue ? resumeSession(SESSIONS_FOLDER, project) : undefined;
  const session = resumed ?? createSession(SESSIONS_FOLDER, project);

  const terminal = new Terminal();
  try {
    const model = new ModelService({
      config,
      apiKey,
      log,
      onRetry: (waitMs) => terminal.showStatus(`The model is busy. Trying again in ${waitMs / 1000}s…`),
    });
    const history = new EditHistory(project, session.resumedPiles, (change) => {
      try {
        session.saveHistory(change);
      } catch (error) {
        terminal.writeLine(`  Could not save this for /undo after a restart: ${messageOf(error)}`);
      }
    });
    const trackChanges = createChangeTracker(new Snapshots(project, SNAPSHOTS_FOLDER), {
      onChanges: (command, files) => {
        terminal.writeLine(formatChanges(files));
        history.recordStep(stepOfCommand(command, files));
      },
      onProblem: (reason) => terminal.writeLine(`  Could not check which files changed: ${reason}`),
    });
    const agent = await createCodingAgent({
      model,
      project,
      contextWindow,
      permissions: new Permissions(terminal.askPermission),
      session,
      onRequest: () => terminal.showStatus('Thinking…'),
      onText: terminal.write,
      onToolCall: (call) => terminal.writeLine(formatCall(call)),
      onSummary: (summary) => terminal.writeLine(`--- Summary, replaces the chat so far ---\n${summary}\n---`),
      onEdit: history.record,
      trackChanges,
      afterEdit: afterEdit
        ? createAfterEdit({
            command: afterEdit,
            project,
            trackChanges,
            isAllowed: (command, signal) => {
              terminal.writeLine(formatCall({ type: 'tool_use', id: '', name: `after every edit, from ${SETTINGS_FILE}`, input: { command } }));
              return terminal.confirm('Run this after every edit in this chat?', signal);
            },
            onResult: (summary) => terminal.writeLine(`  Check after the edit: ${summary}`),
          })
        : undefined,
      onSubagentToolCall: (call) => terminal.writeLine(formatCall(call).replace(/^/gm, '  | ')),
      onSubagentFinish: (tokens) =>
        terminal.writeLine(`  | done, its context: ${tokens.toLocaleString('en-US')} tokens`),
    });

    const question = positionals.join(' ');
    const answer = (text: string) =>
      terminal.cancellable(async (signal) => {
        const { stop_reason, usage } = await agent.ask(text, signal);
        terminal.writeLine(`[${stop_reason}, ${formatUsage(usage, contextWindow)}]\n`);
      });
    const change = async (name: string, plan: Plan | undefined, signal: AbortSignal) => {
      if (!plan) return terminal.writeLine(`Nothing to ${name}\n`);
      terminal.writeLine(formatPlan(plan));
      if (plan.files.length === 0) return terminal.writeLine(`Nothing else to ${name}\n`);
      if (plan.files.every(({ effect }) => effect === Effect.NOTHING)) {
        await plan.apply();
        return terminal.writeLine(`Nothing left to ${name} in this edit\n`);
      }
      if (!(await terminal.confirm('Apply?', signal))) return terminal.writeLine('Nothing was changed\n');
      await plan.apply();
      agent.tell(describeForModel(name, plan));
      terminal.writeLine('Done\n');
    };
    const commands: Record<string, (signal: AbortSignal) => Promise<void>> = {
      '/compact': (signal) => agent.summarize(signal),
      '/undo': async (signal) => change('undo', await history.planUndo(), signal),
      '/redo': async (signal) => change('redo', await history.planRedo(), signal),
    };
    if (values.continue) {
      terminal.writeLine(
        resumed ? `Resumed a chat with ${resumed.messages.length} messages` : 'No saved chat, starting a new one',
      );
    }
    if (question) return await answer(question);

    terminal.writeLine(`Chatting with ${config.model} about ${project}`);
    terminal.writeLine(`/undo and /redo an edit, /compact summarizes the chat, Ctrl+C cancels a reply, Ctrl+D quits. Log: ${file}\n`);
    for await (const line of terminal.lines()) {
      const command = commands[line.trim()];
      const work = command ? terminal.cancellable(command) : answer(line);
      await work.catch((error) => terminal.writeLine(`${messageOf(error)}\n`));
    }
  } finally {
    terminal.close();
  }
}

async function tidyUp() {
  try {
    tidyFolder(LOGS_FOLDER, KEEP_LOGS_DAYS);
    tidyFolder(SESSIONS_FOLDER, KEEP_CHATS_DAYS);
    await deleteOldSnapshots(SNAPSHOTS_FOLDER, KEEP_SNAPSHOTS_DAYS);
  } catch (error) {
    console.error(`Could not tidy up old logs, chats and snapshots: ${messageOf(error)}`);
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

main().catch((error: unknown) => {
  console.error(messageOf(error));
  process.exitCode = 1;
});
