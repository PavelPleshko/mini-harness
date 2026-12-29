# mini-harness

A small coding agent for the terminal, built step by step to learn how one works.
TypeScript, run directly by Node 24 or later. No runtime dependencies: `typescript`
and `@types/node` are only for checking types.

Install [Ollama](https://ollama.com) and get the model once (7.6 GB):

    brew install ollama
    ollama serve               # leave running in its own terminal
    ollama pull qwen3.5:9b

Then:

    npm start                  # chat
    npm start -- "Hello"       # one question, then exit
    npm start -- --continue    # go on with the last chat about this project
    npm test
    npm install && npm run check   # check the types

To save memory, start the server with a smaller context window:

    OLLAMA_CONTEXT_LENGTH=32768 OLLAMA_FLASH_ATTENTION=1 OLLAMA_KV_CACHE_TYPE=q8_0 ollama serve

## Layout

    src/index.ts        the terminal app: connects everything below
    src/agent/          the agent loop and summaries
    src/sessions/       saving and resuming chats
    src/model/          talking to a model: service, providers, message types
    src/context/        the system prompt and project instructions
    src/tools/          what the agent can do
    src/permissions/    what it may do without asking
    src/cli/            the terminal: input, questions, output
    src/shared/utils/   small helpers that belong to no feature
    test/               same folders as src/
    sample/             a practice project for the agent

## Which files it can see
The agent works on the practice project in `sample/`, which has a bug on purpose. Set
`PROJECT=/path/to/project` to use another folder. With an online model, the files it
reads are sent to that provider.

## Project instructions
Put an `AGENTS.md` file in the project's root folder. Its text is added to the system
prompt, so the agent sees it with every request.

## Saved chats
Every chat is saved in `sessions/`, including the text of files the agent read. When the
context is 75% full, the older part is replaced by a summary. `/compact` does it right
away. If you start Ollama with a different context size, set `CONTEXT_WINDOW` to match.

## Online backup
Copy `.env.example` to `.env`, add an OpenRouter key, and run with
`PROVIDER=openrouter npm start -- "Hello"`. It is free for 50 requests a day. Free
providers may keep or train on what you send, so use only code you can share.

Each step has a git tag (`step-01`, ...) and a note in `notes/`.
