# PRD-2 setup facts — fm/chiri-prd-2

- Start at `README.md:5-13`: the three demo commands fit the five-step limit. No key is needed: `src/composition/server.ts:8-15` defaults to `fake`. The README never says how to switch providers, required by `KANBAN.md:452`. `.env.example:1-16` gives the missing settings: select `claude` and set `ANTHROPIC_API_KEY`, or select `openrouter` and set both `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` in `.env.local`.
- `README.md:13` correctly describes gate composition and fake-provider isolation (`package.json:10-16`, `playwright.config.ts:11-19`), but understates browser coverage: the configured `e2e` directory contains both `smoke.spec.ts` and `suggestion-flow.spec.ts`.
- The “page shell” description (`README.md:3`) is stale: `src/app/page.tsx:7-10` loads starter Markdown into `BrowserEditor` with the selected provider. `README.md:1-13` also lacks the architecture list, trade-offs, intentional exclusions, future changes and AI/session account required by `KANBAN.md:453-456`.
- Static inspection only. No install, dev server, gate or paid provider calls; command success (`KANBAN.md:457`) is unverified, not a known failure.
