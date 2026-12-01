# Chiri AI document editor

A single-page Markdown editor in which an AI co-author proposes scoped edits as tracked changes. SPEC.md holds the design; KANBAN.md holds the tickets and the contract every ticket follows.

## Commands

- `npm run dev` starts the app. With no key configured it runs in demo mode on a deterministic fake.
- `npm run check` runs typecheck, lint and unit tests.
- `npm run e2e` runs the browser tests on the fake provider.
- `npm run gate` runs everything and must pass on a fresh clone with no `.env.local`.

## Architecture rule

`src/domain` ← `src/application` ← `src/adapters` ← `src/composition` ← `src/app`. Domain and application import only `effect` and their own layers. Adapters are chosen only in `src/composition/server.ts` and `src/composition/browser.ts`. `tests/architecture.test.ts` enforces this.

## Documentation rule

Look an API up before using it, at the version in `package.json`: Effect at https://effect.website/docs/v4/, everything else through Context7 (SPEC.md section 10.4 lists the library IDs). Library code is not written from memory.

## Secrets rule

Keys live only in `.env.local`, placed there by a human. Never open, print or log any `.env` file other than `.env.example`. Tests use the fake provider and mocked HTTP; nothing automated calls a paid API.

## Maintaining this file

Keep this file for knowledge useful to almost every future agent session in this project.
Do not repeat what the codebase already shows; point to the authoritative file or command instead.
Prefer rewriting or pruning existing entries over appending new ones.
When updating this file, preserve this bar for all agents and keep entries concise.
