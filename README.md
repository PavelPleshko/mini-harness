# mini-harness

A small coding agent for the terminal, built step by step to learn how one works.
TypeScript, run directly by Node 24 or later. No runtime dependencies: `typescript`
and `@types/node` are only for checking types.

Install [Ollama](https://ollama.com) and get the model once (7.6 GB):

    brew install ollama
    ollama serve               # leave running in its own terminal
    ollama pull qwen3.5:9b

Then:

    npm run sample                  # chat about the practice project
    npm run sample -- "Hello"       # one question, then exit
    npm run sample -- --continue    # go on with the last chat about it
    npm test
    npm run eval                    # score the agent, about 10 minutes
    npm install && npm run check   # check the types

Pasted text of several lines is one message. To type several lines, end a line with `\`.

To save memory, start the server with a smaller context window:

    OLLAMA_CONTEXT_LENGTH=32768 OLLAMA_FLASH_ATTENTION=1 OLLAMA_KV_CACHE_TYPE=q8_0 ollama serve

## Layout

    src/index.ts        the terminal app: connects everything below
    src/agent/          the agent loop and summaries
    src/sessions/       saving and resuming chats
    src/model/          talking to a model: service, providers, message types
    src/context/        the system prompt and project instructions
    src/tools/          what the agent can do, including starting subagents
    src/permissions/    what it may do without asking
    src/sandbox/        the limits for commands
    src/undo/           taking back edits
    src/snapshots/      noticing what a command changed
    src/cli/            the terminal: input, questions, output
    src/shared/utils/   small helpers that belong to no feature
    test/               same folders as src/
    evals/              tasks that measure how good the agent is
    sample/             a practice project for the agent

## Which project it works on
The folder you start it in. Run `npm link` here once, and `mini` works in any folder:

    cd ~/some/project
    mini                       # chat about that project
    mini --continue

`npm run sample` uses the practice project in `sample/`, a small shop with a bug on
purpose. `PROJECT=/path/to/project` chooses any folder. Commit your work before you let
it edit real files. With an online model, the files it reads are sent to that provider.

Logs and saved chats always go to this folder, never into your project.

Files that often hold secrets, such as `.env`, keys and `.npmrc`, cannot be read, edited
or searched by the file tools. The list is in `src/tools/secret-files.ts`.

The search also skips `node_modules` and everything Git ignores, such as `dist`. The agent
can include these files if you ask about them, but never the secret ones.

## Undo
`/undo` takes back the last edit of the agent, or everything its last `bash` command did to
your files, and `/redo` puts it back. If you changed a file in the meantime, your lines stay.
It shows the result first and asks. It needs Git installed. After a restart, `--continue`
brings the undo history back with the chat, except for steps with over 10 million characters.

## A check after every edit
Put a file named `mini-harness.json` into your project:

```json
{ "afterEdit": "npm test" }
```

After each edit, the harness runs this command and tells the agent if it passed. It asks you
once in each chat, before the first run. The command runs in the sandbox, like every other.

## Sandbox
Every `bash` command runs in the macOS sandbox, after you approve it. It has no internet,
cannot read your other files or secret files, and can write only in the project, except
`.git`. So run `npm install` and `git commit` yourself. On other systems `bash` is off.
Each system has its own file in `src/sandbox/systems/`.

## Snapshots
Before and after each command, the harness takes a snapshot of the project. It shows which
files the command changed, and `/undo` uses the old versions. The snapshots are in a hidden
Git repository in `~/.mini-harness/snapshots`, only on your computer, and are deleted after
14 days without use. They leave out secret files, files Git ignores, `node_modules` and new
files over 2 MB, so `/undo` cannot bring those back.

## Project instructions
Put an `AGENTS.md` file in the project's root folder. Its text is added to the system
prompt, so the agent sees it with every request.

## Saved chats
Every chat is saved in `sessions/`, including the text of files the agent read, and the old
and new text of files it changed, for `/undo`. Chats are deleted 90 days after their last
use, logs after 14 days. When the context is 75% full, the older part is replaced by a summary. `/compact` does it right
away. If you start Ollama with a different context size, set `CONTEXT_WINDOW` to match.

## Online backup
Copy `.env.example` to `.env`, add an OpenRouter key, and run with
`PROVIDER=openrouter npm start -- "Hello"`. It is free for 50 requests a day. Free
providers may keep or train on what you send, so use only code you can share.

Each step has a git tag (`step-01`, ...) and a note in `notes/`.
