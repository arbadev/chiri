# Code Context

## Files Retrieved
- `README.md:20` and `.env.example:16` are the only tracked documentation locations that hardcode the current OpenRouter example slug.
- `SPEC.md:502–505,583–588` covers config, the provider comparison, and why OpenRouter currently omits effort. `KANBAN.md:389–414` is Card 2; lines 409 and 414 cover required model config and example verification. `src/adapters/outbound/suggestion/README.md:1` has no provider settings yet.
- `src/adapters/outbound/suggestion/openrouter.ts:12–16,113–129` owns config and wire construction. `src/adapters/outbound/suggestion/claude.ts:15–17,76–77` is the validation precedent.
- `src/adapters/outbound/suggestion/prices.ts:3–23` owns exact-slug rates. `src/adapters/outbound/suggestion/openrouter.ts:44–58` maps reported and estimated cost; `src/adapters/outbound/suggestion/claude.ts:61–64` shares the estimator.
- `tests/adapters/suggestion/openrouter.test.ts:22–27,51–76,151–162` owns env setup, example smoke coverage, exact wire shape, and invalid-config/no-fetch coverage. `tests/adapters/suggestion/claude.test.ts:185–192` verifies unknown effort is rejected before fetch. `tests/adapters/suggestion/usage.test.ts:26–40,89–124` covers exact rates and OpenRouter cost precedence.

## Key Code
- `callOpenRouter` parses env before fetch and maps config errors to `GeneratorMisconfigured`. Its POST body is exactly `model`, `messages`, strict `response_format`, `provider: { require_parameters: true }`, and `max_completion_tokens: 16_000`. Optional effort is the only wire addition; the unset case should preserve that exact body. Explicitly unset the new env variable in the wire test setup so a developer’s ambient value cannot change the fixture.
- Claude uses `Config.schema(Schema.Literals(["low", "medium", "high", "xhigh", "max"]), "CLAUDE_EFFORT").pipe(Config.withDefault("low"))`; an unknown value fails config parsing rather than taking the default. The same file’s workspace setting demonstrates `Config.option` for absence, not an effort allowlist.
- Cost estimation uses the **serving** slug, never the requested slug; valid reported cost wins, and BYOK, malformed reported cost, or unreadable/nonzero cache counts prevent estimation. Rate entries are USD per million tokens; the cited OpenRouter feed is per token.

## Architecture
Composition (`src/composition/server.ts:11,33`) selects the adapter, and the live eval entry point (`scripts/eval.ts:56–70`) uses the same `callOpenRouter`; neither needs edits. Outside the owners, `docs/live-checks.md:15` refers generically to the copied example and stays accurate if the new slug supports strict JSON schema. Other test model stubs are fixtures, not examples to migrate. Keep any spelling-only change at `tests/fixtures/ai/eval/spelling-only.json:10`, not in the shared matcher at `tests/fixtures/ai/check-draft.ts:112`.

## Start Here
Open `src/adapters/outbound/suggestion/openrouter.ts:113–129` beside `tests/adapters/suggestion/openrouter.test.ts:51–76,151–162`: these anchor the unchanged unset wire body, the opted-in body, and pre-fetch rejection.

No files changed or tests, evals, or live calls run. GPT Luna’s exact slug, supported efforts, strict-schema routing, and current rates were not independently verified.