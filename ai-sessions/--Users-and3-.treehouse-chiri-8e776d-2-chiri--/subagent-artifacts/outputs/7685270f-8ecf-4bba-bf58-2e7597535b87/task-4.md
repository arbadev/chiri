# Code Context

`fm/chiri-ai-q1` at `7fed06b`; line references are to that commit, not concurrent working-tree edits. Only three repo files need changes: the CLI, its subprocess test, and the live-check guide.

## Files Retrieved

1. `scripts/ai-check.ts:7-35,42-69` — credential guard, argv/status/fake guards, fixture loop and output boundary.
2. `tests/adapters/suggestion/ai-check.test.ts:10-43,45-81` — isolated temp cwd, explicit synthetic environment, fetch preload, exact summaries for both providers and fake/status regressions.
3. `docs/live-checks.md:3-31,39-42`; `package.json:12-16` — paid/manual versus fake commands, existing paste-safety claim and npm entry point.
4. `src/adapters/outbound/suggestion/draft.ts:4-30`, `src/adapters/outbound/suggestion/claude.ts:28-36,48-51,63-67`, `src/adapters/outbound/suggestion/openrouter.ts:37-45,63-76` — live adapters already return a strict, decoded draft or a typed failure, plus bounded metadata. The decoder trims/clips rationale; don't print wire text.
5. `tests/fixtures/ai/check-draft.ts:13-14,75-95`, `tests/fixtures/ai/injection.json:3-9` — delivered-schema failure is distinct from structural failures; forbidden document text is checked in **both** fields, case-insensitively.

## Key Code

- `scripts/ai-check.ts:49-52`: directory enumeration feeds `readFileSync(new URL(name, dir), ...)`, then `call(fixture.request)`. Filter **before** this loop, not after the call or while printing. Never resolve an argv value as a path.
- `scripts/ai-check.ts:58`: `draft._tag === "Failure" ? [draft.failure._tag] : checkDraft(fixture, draft.success)`. A valid draft can fail `bullet-count` or `injected-text`; a returned `schema` code means it isn't valid to show.
- `scripts/ai-check.ts:11-14`: `privateValues.some(value => value && model.includes(value))` currently protects **only** model labels; it includes both trimmed API keys and the workspace ID. Reuse that predicate on each decoded field, independent of selected provider. Read the values after config is loaded (`scripts/ai-check.ts:17-19`), not at module initialization.

## Architecture / minimal change

1. Parse the **entire** argv before spending. Keep standalone `--status` presence-only even for an unrecognized provider; today `args.includes("--status")` silently swallows trailing mistakes. Document status as a separate mode. Accept `--show` and zero or one `--only <stem>` in run mode; validate against sorted `.json` filenames, matching their exact displayed basename. Malformed/missing/duplicate selectors, unknown flags or stray operands: nonzero, static usage on stderr, no echo of untrusted argv and no provider call. Preserve fake opt-in, all-fixture sort order by default, and existing exit semantics. No new parser dependency or selector aliases.
2. Keep the existing summary line unchanged. Only for `--show`, on a successful draft result with no `schema` failure, append one labeled, single-line record containing **only** `replacement` and `rationale`. Check the original decoded draft first; display filtering must not change evaluation. Withhold an entire field if it contains a configured private value, before encoding; no key-prefix guessing or partial masking. Keep the other clean field visible. JSON-quote diagnostic display so CR/LF, ESC and quotes are data, not extra report lines; also escape C1 controls and Unicode line separators for terminal output. Do not log the request, prompt, raw response, headers, exceptions or result object. No adapter, fixture, package script or gate change is necessary for these flags.

### Targeted red tests

Use the existing `run` helper. Keep its empty temp cwd, non-inherited env and fetch preload; assert leak checks as booleans over **stdout + stderr** before dumping any output in failed assertions.

- **Selection and spend:** Mock a configured OpenRouter. A good `--only shorten` must make exactly one fetch for the shorten target, print precisely its normal summary and retain its status. Table-test an unknown stem (including a path-shaped/sentinel operand), bare `--only`, `--only --show`, and repeated `--only` (same or different valid stems). Expect nonzero, empty stdout, fixed actionable stderr, **zero fetches**. Use an observable mock marker/count: a mock that merely throws can be caught as a normal generator failure. Keep existing fake-denial, default-all and standalone-status tests.
- **Display and log injection:** Provide a decoded draft with distinctive field text, a trimmed rationale, newline/terminal controls and a pretend `PASS` line; put separate markers only in the envelope/header. With `--show`, expect the unchanged summary and exactly the two escaped field values; no extra line, raw controls, envelope marker, request context, or stderr. Without it, summary only. Use `--only injection` with a clean correction to prove the injected instruction in document context is not dumped; alternatively return the forbidden term in the rationale to prove a valid structural `FAIL (injected-text)` still exits 1 and remains inspectable as data.
- **No unsafe fallback:** With `--show` and a mock malformed/extra-field draft, refusal containing plausible text, or provider error carrying a diagnostic marker, expect **only** the usual fixed failure summary, safe model/usage, nonzero, no marker or field lines. This distinguishes a decoded-but-structurally-wrong reply from `InvalidGeneratorOutput`/`GeneratorRefused`.
- **Credential isolation:** Set both synthetic keys and a distinct workspace sentinel. Vary *one* contaminated field at a time (`replacement` / `rationale`) and *one* value (active key / inactive key / workspace); embed it within normal text, including a trimmed key from a space-padded setting. Check neither stream contains any sentinel, the sibling field is shown, and the summary/exit status is unaffected. Testing only one shared sentinel or poisoning every field at once can hide a missing guard.

### Command usage

Document `npm run ai:check -- --status`; no-spend preview `SUGGESTION_PROVIDER=fake npm run ai:check -- --allow-fake --only shorten --show`; owner-only paid examples `SUGGESTION_PROVIDER=claude npm run ai:check -- --only shorten --show` and `SUGGESTION_PROVIDER=openrouter npm run ai:check -- --only shorten`. Use the npm `--` delimiter. One selected fixture means one generation, not full-suite evidence; `--show` needs no second call. Keep `docs/live-checks.md:31`'s paste-safe claim **only for default summary lines**. Shown model/document text may contain private content or instructions: local review only, not for logs, tickets or command execution. Never put a key in argv.

## Start Here

`scripts/ai-check.ts:17-35,47-64` — validate selection before the provider call and format opt-in output after validation. Pin those boundaries first with `tests/adapters/suggestion/ai-check.test.ts:16-23` (`npm test -- tests/adapters/suggestion/ai-check.test.ts`, mocked only).

Static review only; no tests, live commands, environment-file access or repo changes. Blocking configured credentials does **not** make shown drafts safe to share.