# mini-harness

A small coding agent for the terminal, built step by step to learn how one works.
Node 24 or later, no npm dependencies.

    cp .env.example .env     # then put your OpenRouter key in .env
    npm start -- "Hello"
    npm test

The default model is free on OpenRouter (50 requests a day). Free providers may keep
or train on what you send, so use it only with code you are happy to share.

Each step has a git tag (`step-01`, ...) and a note in `notes/`.
