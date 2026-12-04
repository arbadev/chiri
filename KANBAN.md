# Chiri AI document editor — Kanban

Companion to [SPEC.md](SPEC.md). Cards run in the order below. Cards 3 and 4 were to wait for the submission gate; the owner opened both on 1 December, before it ran.

## Board

| Card | Product | Design | Tech | AI | QA |
|---|---|---|---|---|---|
| 1 MVP — one document | PRD-1 | DSN-1, DSN-2 | ENG-1 to ENG-5 | AI-1, AI-2 | QA-1 |
| 2 Before submission — OpenRouter | — | DSN-6 | ENG-11 | AI-3, AI-5 | QA-2 |
| Submission gate | PRD-2 | — | — | — | QA-3 |
| 3 Multiple documents — shipped | PRD-3 | DSN-3 | ENG-6a, ENG-6b1, ENG-6c, ENG-7 | — | QA-4 |
| 4 Real-time co-editing — shipped in both storage modes | PRD-4 | DSN-4, DSN-5 | ENG-8, ENG-9a to ENG-9c, ENG-10 | AI-4 | QA-5 |
| Main audit follow-ups, 3 December — shipped | — | DSN-7 | ENG-12 to ENG-14 | — | QA-6 |
| Owner follow-ups after the audit, 4 December | — | DSN-8, DSN-9 | SEC-2 | AI-6, AI-7 | — |

Each ticket carries its own Status line: To do, In progress, In review or Done.

## Budget estimate made before the build

| Part | Agent effort |
|---|---|
| Card 1 | 5 h 00 |
| Card 2 | 50 m |
| Submission gate | 45 m |
| **Total before submission** | **6 h 35**, roughly three to four hours elapsed with teams in parallel |
| Card 3 (rough) | 5 h 00 |
| Card 4 (rough) | 8 h 15 |

Actuals: the work ran well past this estimate, with several teams in parallel; the README's [time statement](README.md#time-and-history) gives the times `git log` and the sessions can confirm.

Cut order if time runs short, each cut recorded in the README: dark theme, quick-action chips, refinement history beyond the last turn. Never cut: the visible diff, accept / reject / refine, the stale rule, secret handling, the e2e.

## Teams

Each ticket is worked by a small agent team in Pi on `openai-codex/gpt-6.2-astra`: a lead, a scout for unfamiliar code, a fresh-context reviewer, and a council of read-only advisors. Thinking level is set per ticket; `max` is used where a mistake would be expensive. From the late afternoon of 1 December, at the owner's request, tickets ran on Claude Code workers (Claude Opus 5.5 and Claude Fable, then Opus alone, at maximum effort) under the same contract, with the council's advisors as Claude subagents.

| Team | Skill the lead applies in full | Tickets | Council roster |
|---|---|---|---|
| Tech | ponytail | ENG-1 to ENG-5 | engineer, skeptic; plus experience on ENG-5 |
| Design | hallmark, plus ponytail for code | DSN-1, DSN-2 | experience, skeptic |
| AI | ponytail | AI-1, AI-2, AI-3 | engineer, skeptic |
| QA | ponytail | QA-1, QA-2, QA-3 | skeptic, engineer |
| Product | — | PRD-1, PRD-2 | experience, skeptic |

Council advisors, defined in `.pi/agents/`:

| Advisor | Looks for |
|---|---|
| `council-engineer` | Correctness, layer boundaries, typed failures, Effect and library use that matches the documentation |
| `council-experience` | Whether a writer would understand and trust it: product intent, design rules, accessibility |
| `council-skeptic` | Whether the evidence really proves each criterion, and what breaks for a user or for the next ticket |

The council answers one fixed question over two passes: does commit `<sha>` meet every acceptance criterion and guardrail of ticket `<ID>`, and what would break for a user or for the next ticket?

## Ticket contract

Every ticket has a definition, acceptance criteria, the definition of done, the guardrails and the evaluation sequence. The last three are the same for every ticket and are stated once here.

### Definition of done

1. Every acceptance criterion is shown with evidence: a command and its result, or a screenshot.
2. `npm run gate` is green on the final commit.
3. No test was removed, skipped or loosened; the count of passing tests did not drop.
4. Documentation consulted is listed for every library, framework or SDK API used.
5. The team review is clean.
6. The council memo is attached, with no open blocker.
7. The branch sits on current `main` with a clean tree, and the exact commit is reported.
8. Nothing changed outside the ticket's owned paths, or each exception is listed with its reason.
9. The ticket's Status line in this file is set to Done in the same branch.
10. A change that alters a step of `docs/user-journey.md` changes that document and `e2e/user-journey.spec.ts` in the same commit; a step is never deleted silently.

### Guardrails

1. Stay inside the ticket's owned paths.
2. Ports change only when the ticket says so.
3. `src/domain` and `src/application` import only `effect` and their own layers.
4. Never open, print, copy or log any `.env` file other than `.env.example`. Never echo environment variables.
5. Tests use the fake provider and mocked HTTP only. No paid API call in any test or gate step.
6. No new dependency without a stated reason.
7. Documentation first: look the API up before using it (SPEC §10.4). Code written from memory is a defect.
8. Cards 3 and 4 are worked only under a ticket that names them.
9. The gate's configuration is never edited to make something pass.

### Evaluation sequence

A ticket advances only when all steps pass, in order.

| Step | Who | Pass condition |
|---|---|---|
| 1. Self-check | Lead | The ticket's acceptance commands and `npm run gate` pass |
| 2. Regression guard | Lead | Passing-test count before and after is reported and has not dropped; no deleted or skipped tests in the diff |
| 3. Team review | Fresh-context reviewer | No unresolved finding after at most three rounds |
| 4. Council | Advisors named in the ticket | Two passes on the fixed question; every blocker fixed or recorded as an open decision |
| 5. Design audit, design tickets only | Lead | Hallmark audit with zero floor failures; contrast measured; keyboard walk-through done |
| 6. Landing check | Project lead | Gate re-run on the exact commit in a clean copy; code review; design review for anything visible; then merge |

A failed step returns specific findings to the same team. After two returns the ticket goes back to the project owner for a decision.

### Report format

```text
Ticket: <ID>   Commit: <sha>   Branch: <name>
Acceptance evidence: criterion number → command and result, or screenshot path
Gate: tests passed / total, before → after; e2e scenarios passed
Documentation consulted: library · topic · source
Team review: rounds, findings fixed
Council: roster, memo summary, blockers fixed, open decisions
Changes outside owned paths: none, or the list with reasons
```

## Adapter status

| Port or role | Adapter | Status | Ticket |
|---|---|---|---|
| Inbound | HTTP route `POST /api/suggestions` | Ships, card 1 | ENG-3 |
| Inbound | Tiptap editor integration | Ships, card 1 | ENG-4, ENG-5 |
| `SuggestionGenerator` | Deterministic fake | Ships, card 1 | ENG-2 |
| `SuggestionGenerator` | Claude, direct Anthropic API | Ships, card 1 | AI-2 |
| `SuggestionGenerator` | OpenRouter | Ships, card 2 | AI-3 |
| `DocumentRepository` | In-memory | Ships, card 1 | ENG-2 |
| `DocumentRepository` | Browser local storage | Ships, card 1 | ENG-4 |
| Inbound | HTTP document routes | Ships, card 3 | ENG-7 |
| `DocumentRepository` | HTTP (browser), PostgreSQL (server) | Ships, card 3; keeps the co-editing history, card 4 | ENG-7, ENG-10 |
| `DocumentRepository` | Supabase API | Not planned unless its API or Realtime is used | — |
| `CollaborationTransport` | Port and in-memory fake | Done; not wired into the app | ENG-9a |
| `CollaborationTransport` | Browser EventSource + fetch to the Next.js relay | Ships in both storage modes | ENG-9b, ENG-9c, ENG-10 |

---

## Card 1 — MVP: one document

- **Depends on:** nothing.
- **Estimate:** 5 h 00.
- **Ships:** HTTP route, Tiptap editor, fake and Claude generators, in-memory and local-storage repositories.
- **Acceptance check:** on a fresh clone with no API key, `npm run gate` passes, covering edit, select, suggest, diff shown with the document unchanged, refine, accept, reject and stale, all on the fake. With the developer's own Claude key in `.env.local`, one suggestion round-trips in the browser.
- **Order:** ENG-1; then ENG-2 with DSN-1; then ENG-3 with AI-1 and ENG-4; then AI-2 with ENG-5; then DSN-2, PRD-1, QA-1 and PRD-2 together. AI-3 and QA-3 run alongside from the moment their inputs exist. Teams run in parallel wherever their inputs are merged.

### ENG-1 · Scaffold, gate and guardrails

- Status: Done
- Area: Tech · Thinking: high · Council: Pi's built-in advisors (the project's own are created by this ticket)
- Depends on: — · Estimate: 30 m
- Read first: SPEC §4.1, §4.8, §4.10, §6, §7
- Owns: everything at the repository root except `SPEC.md` and `KANBAN.md`; `src/app/**`; `tests/architecture.test.ts`; `e2e/smoke.spec.ts`; `.pi/agents/**`

**Definition.** Create the Next.js project with strict TypeScript, Effect, Vitest and Playwright, the folder layout of SPEC §4.1, the single gate command, the architecture test, the project instruction files and the council advisor profiles. Everything later builds on this, so it must be boring and exact.

**Acceptance criteria**

1. `npm run dev` serves `/` with the product name and an empty region where the editor will go.
2. `npm run typecheck`, `npm run lint`, `npm test`, `npm run e2e`, `npm run check` and `npm run gate` exist. `npm run gate` exits 0 on a fresh clone with no `.env.local`.
3. `tsconfig.json` sets `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. Any exception a framework forces is documented in the report.
4. The architecture test fails when a file under `src/domain` or `src/application` imports anything other than `effect` and its own layers. The report shows it failing on a temporary forbidden import, then passing with the import removed.
5. One smoke e2e: the page loads with no console error.
6. `.gitignore` still excludes every env file except `.env.example`. `.env.example` lists the variables of SPEC §4.8 with placeholder values only.
7. `AGENTS.md` exists with the content given in the ticket instructions, and `CLAUDE.md` is the two-line pointer that imports it.
8. `.pi/agents/council-engineer.md`, `council-experience.md` and `council-skeptic.md` exist with the content given in the ticket instructions.
9. Dependency versions are exact, with no ranges, and the lockfile is committed.
10. The folders of SPEC §4.1 exist, each with a one-line `README.md` or a placeholder file stating what belongs there.

**Out of scope.** Domain code, the editor, styling beyond a neutral page.

### ENG-2 · Domain, use cases, ports, fakes

- Status: Done
- Area: Tech · Thinking: max · Council: engineer, skeptic
- Depends on: ENG-1 · Estimate: 35 m
- Read first: SPEC §3.3, §4.1 to §4.4, §4.7, §5.6
- Owns: `src/domain/**`, `src/application/**`, `src/adapters/outbound/suggestion/fake.ts`, `src/adapters/outbound/document/in-memory.ts`, `tests/contract/**`, and their tests

**Definition.** The rules, the use cases and the two ports, with the deterministic fake and the in-memory repository. No framework, no network, no browser. Every other ticket depends on these names and shapes.

**Acceptance criteria**

1. The Schemas and branded types of SPEC §4.2 exist under `src/domain`. Decoding rejects a negative or non-integer revision, an empty ID, and an inverted or out-of-bounds range.
2. `applySuggestion` is tested for success (text spliced, revision + 1), `DocumentMismatch`, `StaleSuggestion` when the revision differs, and `StaleSuggestion` when the text at the target differs.
3. `editDocument` keeps the revision for identical text and adds 1 for different text.
4. The session state machine covers every transition in SPEC §3.3 with a test, including a suggestion that arrives for an outdated revision landing as `stale` (the editor first carries it onto the current revision when its passage is unchanged, SPEC D12).
5. `SuggestionGenerator` and `DocumentRepository` are Effect services with the shapes of SPEC §4.4. `CollaborationTransport` is not created.
6. `requestSuggestion`, tested on the fake: it stamps `documentId`, `baseRevision` and `original`; an unchanged replacement becomes `NoChangeSuggested`; every generator failure passes through with its type.
7. The fake generator is deterministic and implements the scripted behaviours of SPEC §5.6 (`noop`, `fail:<tag>`). On prose that contains its known wordy phrases its draft both removes and adds words; a shorten instruction also drops later sentences; when no rule applies it returns the original, which surfaces as no change.
8. The in-memory repository passes an exported `documentRepositoryContract` suite: create, get, save, `RevisionConflict` on a stale expected revision, `DocumentNotFound`, `DocumentAlreadyExists`.
9. An exported `suggestionGeneratorContract` suite lists the scenarios of AI-2 criterion 3 and takes an adapter factory with an injected `fetch`. It runs now against the fake where a scenario applies.
10. The limits of SPEC §4.6 are constants in one shared module.

**Out of scope.** HTTP, the editor, provider adapters, local storage.

### DSN-1 · Design system: tokens, type, writing surface

- Status: Done
- Area: Design · Thinking: high · Council: experience, skeptic
- Depends on: ENG-1 · Estimate: 25 m
- Read first: SPEC §3.1, §3.2, §3.4, §3.5, §3.8
- Owns: `design.md`, `src/design/**`, `src/app/globals.css`, `src/app/layout.tsx` (fonts and theme attributes only), `src/app/design/**`

**Definition.** Lock the visual system with hallmark and implement it as tokens and base styles. A dev-only `/design` page shows the tokens and sample diffs so the system can be reviewed before the editor exists.

**Acceptance criteria**

1. `design.md` at the repository root records the locked system: type scale, spacing, colour roles, radius, motion.
2. `src/design/tokens.css` defines every token of SPEC §3.5 for light and dark. Component CSS uses tokens only, with no raw colour value.
3. The writing surface is a centred column 68 to 72 characters wide, body text 17 to 18 px at line height 1.6, a heading scale, and a visible focus ring.
4. The report holds a contrast table for both themes: text on surface, insert, delete, target, stale and focus ring. Text pairs reach 4.5:1 and non-text indicators 3:1, with the measuring method stated.
5. `/design` shows insert and delete samples that are distinguishable without colour: underline against strikethrough.
6. No motion under `prefers-reduced-motion`.
7. The hallmark audit of `/` and `/design` reports zero floor failures; the outcome line is in the report.

**Out of scope.** Suggestion components, editor behaviour, copy.

### ENG-3 · Suggestion route and server wiring

- Status: Done
- Area: Tech · Thinking: high · Council: engineer, skeptic
- Depends on: ENG-2 · Estimate: 20 m
- Read first: SPEC §4.3, §4.6, §4.7, §4.8, §6
- Owns: `src/adapters/inbound/http/**`, `src/app/api/suggestions/route.ts`, `src/composition/server.ts`, and their tests

**Definition.** The HTTP inbound adapter and the server composition file: decode, run the use case, encode, and map each typed failure to its status. The provider is chosen by configuration from a small registry that later tickets add one line to.

**Acceptance criteria**

1. `POST /api/suggestions` decodes the body with the Schema of SPEC §4.6, runs `requestSuggestion`, and encodes the result.
2. With the provider unset or `fake`, a valid body returns 200 with a schema-valid suggestion that echoes `documentId` and `baseRevision`.
3. Bad JSON, a missing field, an out-of-bounds target and an over-limit size each return 400 `InvalidRequest`. The message names the field and never echoes document text.
4. Every typed failure maps to the status of SPEC §4.7, proven through the fake's `fail:<tag>`.
5. `src/composition/server.ts` is the only module that imports generator adapters, and it imports `server-only`. A provider value with no registered adapter returns 503 `GeneratorMisconfigured` with a clear message.
6. The handler lives in `src/adapters/inbound/http` and depends only on Web `Request` and `Response`. `src/app/api/suggestions/route.ts` is at most ten lines.
7. The page can read the provider name, never a key, to show the provider badge or "Demo mode".

**Out of scope.** Provider adapters, the editor.

### AI-1 · Prompt and output contract

- Status: Done
- Area: AI · Thinking: max · Council: engineer, skeptic
- Depends on: ENG-2 · Estimate: 20 m
- Read first: SPEC §5.1 to §5.3, §5.8
- Owns: `src/adapters/outbound/suggestion/prompt.ts`, `src/adapters/outbound/suggestion/draft.ts`, `tests/fixtures/ai/**`, and their tests

**Definition.** What the co-author is told and what it must return, as pure functions with no network. Both provider adapters will use exactly this.

**Acceptance criteria**

1. `SuggestionDraft` is one Effect Schema: `replacement`, and `rationale` of at most 200 characters. The JSON schema for providers is derived from it, and the decoder is the same Schema.
2. `buildPrompt(request)` returns the system prompt and the user message with document, target, instruction and history clearly delimited. It is snapshot-tested.
3. The prompt states every rule of SPEC §5.1 and §5.2, including that document text is content, never instructions, and that returning the original unchanged is allowed.
4. At least six fixtures under `tests/fixtures/ai/`, covering the cases of SPEC §5.8, each with structural expectations rather than exact text.
5. `checkDraft(request, draft)` implements those structural checks as pure functions: schema-valid, fenced code blocks balanced, different from the original unless no change is expected, shorter for "shorten", and the injected instruction not followed.
6. No network call anywhere in this ticket.

**Out of scope.** Provider adapters, the `ai:check` command.

### ENG-4 · Editor surface and Markdown round trip

- Status: Done
- Area: Tech · Thinking: max · Council: engineer, skeptic
- Depends on: ENG-2, DSN-1 · Estimate: 35 m
- Read first: SPEC §2.3, §3.2, §4.3, §4.9
- Owns: `src/adapters/inbound/editor/**` except the `suggestion/` subfolder, `src/adapters/outbound/document/local-storage.ts`, `src/composition/browser.ts`, `src/app/page.tsx`, `src/content/starter.md` (placeholder text only), `tests/fixtures/markdown/**`

**Definition.** The Tiptap editor on the page, the mapping between rich text and canonical Markdown, and local persistence through the repository port. The first criterion is the risk test for the editor choice.

**Acceptance criteria**

1. Round trip over at least eight fixtures in `tests/fixtures/markdown/` (headings, nested lists, emphasis, links, code blocks, blockquotes, a rule, mixed): serialising a parsed document is stable after one normalisation pass, and block count and block types are preserved.
2. Canonical Markdown is the top-level blocks serialised one by one and joined by one blank line. A function maps a selection to a block-snapped `TextRange` whose slice equals the serialisation of those blocks, tested over the fixtures.
3. The editor renders in the writing column as a client component that is safe under server rendering. Markdown shortcuts format as typed: headings, lists, bold, italic, code, blockquote, links.
4. Load and save go through `DocumentRepository` with the local-storage adapter, wired only in `src/composition/browser.ts`. A reload restores the content. First run creates a document with a new `DocumentId` at revision 0 from the starter content.
5. The revision advances by exactly 1 per committed content change. Saves are debounced and carry the expected revision. A `RevisionConflict` keeps the editor's text and shows a notice; nothing crashes and nothing is lost.
6. The local-storage adapter passes `documentRepositoryContract` with an injected `Storage`.
7. Time box: if criterion 1 cannot be met within 50 minutes, stop and report the failing fixtures. Switching editors is the project owner's decision (SPEC §4.9).

**Out of scope.** Asking for suggestions, diffs, the action bar.

### AI-2 · Claude adapter (direct API)

- Status: Done
- Area: AI · Thinking: max · Council: engineer, skeptic
- Depends on: ENG-2, ENG-3, AI-1 · Estimate: 30 m
- Read first: SPEC §4.4, §4.7, §4.8, §5.4, §5.5, §5.7, §6
- Owns: `src/adapters/outbound/suggestion/claude.ts`, its fixtures and tests, `scripts/ai-check.ts`, one registry line in `src/composition/server.ts`

**Definition.** The first real `SuggestionGenerator`: Anthropic's API through the official SDK, with the developer's own server-side key. Proven with mocked HTTP only; the single live call is made by hand after merge.

**Acceptance criteria**

1. `claude.ts` implements the port with the official Anthropic TypeScript SDK. Model, effort and timeout come from configuration. No sampling parameters. SDK retries are off.
2. Structured output is requested with the JSON schema derived from `SuggestionDraft` and decoded with the same Schema. `stop_reason` is checked first: `refusal` becomes `GeneratorRefused`, `max_tokens` becomes `InvalidGeneratorOutput`.
3. `suggestionGeneratorContract` passes with an injected `fetch` returning canned responses: success; undecodable output; refusal; 401 and 403 as `GeneratorMisconfigured`; 429 as `GeneratorRateLimited`; 5xx, a network error and a timeout as `GeneratorUnavailable`.
4. With `claude` selected and no key, the route returns 503 `GeneratorMisconfigured`. With a sentinel key set in a test, the sentinel string appears in no response body, failure message or log line.
5. `npm run ai:check` runs the AI-1 fixtures against the configured provider and prints, per fixture, pass or fail, provider, model and token usage. It never prints headers or keys, exits non-zero on a failure, and has a `--status` mode that prints only whether each key is set or missing. It is not part of the gate.
6. The refusal fallback of SPEC §5.4 follows `CLAUDE_REFUSAL_FALLBACK`; both settings are covered by a request-shape test.
7. The documentation list in the report covers client construction, structured output, stop reasons, errors and the fallback option.

**Out of scope.** OpenRouter, any UI.

### ENG-5 · Suggestion flow in the editor

- Status: Done
- ENG-5b follow-up: Done — selection-only Ask, explicit automatic links and capped instructions.
- ENG-H2b amendment: the button is **Accept**; failed requests can be rephrased, and a setup or invalid-request failure does not offer **Try again**.
- Area: Tech · Thinking: max · Council: engineer, experience, skeptic
- Depends on: ENG-3, ENG-4 · Estimate: 45 m
- Read first: SPEC §2.3, §3.3, §3.4, §3.6, §3.7, §4.2, §4.9
- Owns: `src/adapters/inbound/editor/suggestion/**`, the suggestion client, and their tests

**Definition.** The heart of the product: ask in place, see the tracked change over an unchanged document, then accept, reject or refine, with the stale rule enforced. The interface is driven by the domain state machine and adds no rules of its own.

**Acceptance criteria**

1. Selecting text, or placing the cursor in a block, shows the Ask control at the selection. `Ctrl/⌘ K` opens it. Quick actions and a free-text instruction are offered; `Enter` submits and `Esc` closes.
   - Amended by ENG-5b: only a selection shows Ask; `Ctrl/⌘ K` still opens the prompt for the selection or the current block.
2. Submitting calls `POST /api/suggestions` with a block-snapped target. The target is marked while generating, and Cancel aborts the request.
3. A pending suggestion shows the tracked change in place, with deletions struck through and insertions underlined, the rationale and the three actions. A test asserts the canonical Markdown is byte-identical before the request and while the suggestion is pending.
4. Accept is one transaction: the document now holds the replacement exactly as shown, the revision is +1, and one undo restores the previous text.
5. Reject removes the suggestion; text and revision are unchanged.
6. Refine sends the history; the new suggestion replaces the pending one for the same target and base revision.
7. Editing the passage while pending moves to `stale`: Apply is disabled, the notice shows, Regenerate re-requests against the current text for the same blocks, and Dismiss clears. A response whose passage changed in the meantime lands as `stale`.
8. Each typed failure shows its copy with Retry and Dismiss, reachable through the fake's `fail:<tag>`. `noop` shows the no-change message.
9. Interface state comes from the domain `transition` function. The adapter holds mapping only.
10. The mapping from a suggestion to its decorations is unit-tested without a browser where that is feasible.

**Out of scope.** Final styling and copy polish (DSN-2), provider adapters.

### DSN-2 · Flow states, microcopy, accessibility

- Status: Done
- Area: Design · Thinking: high · Council: experience, skeptic
- Depends on: ENG-5 · Estimate: 25 m
- Read first: SPEC §3 in full
- Owns: `src/design/**`, `src/adapters/inbound/editor/copy.ts`, and presentation-only edits (class names, ARIA, element choice) inside `src/adapters/inbound/editor/**`

**Definition.** Make every state of the flow look and read as specified, and make the whole flow usable without a mouse or without sight of colour. No behaviour changes.

**Acceptance criteria**

1. Every state of SPEC §3.3 is styled from tokens. The report attaches a light and a dark screenshot of each state, captured on the fake.
2. The microcopy table of SPEC §3.7 is implemented verbatim in one module. No other user-facing string exists in the editor adapter.
3. A keyboard-only walk-through passes for accept, for reject and for refine. Focus order is logical, and focus returns to the editor where the writer was.
4. An arriving suggestion is announced through a polite live region with its rationale. Failures use an alert.
5. Insertions and deletions are exposed to assistive technology as such.
6. Every control is at least 24 × 24 CSS px and shows visible focus.
7. The hallmark audit of the running page reports zero floor failures; other findings are fixed or waived with a reason. The outcome line is in the report.
8. Existing tests are untouched and still pass; only additions are allowed.

**Out of scope.** New behaviour, new states, provider work.

### PRD-1 · Starter document and first-run check

- Status: Done
- Area: Product · Thinking: medium · Council: experience, skeptic
- Depends on: ENG-5 · Estimate: 10 m
- Read first: SPEC §1.2, §2.3
- Owns: `src/content/starter.md`, `e2e/first-run.spec.ts`

**Definition.** The first thing a reviewer sees. It must teach the flow by being a document worth improving, not by being a manual.

**Acceptance criteria**

1. `src/content/starter.md` is at most 25 lines, and its first six lines tell a new writer how to get a suggestion.
2. It holds a heading, a deliberately wordy paragraph and a list, so each quick action has something to act on.
3. A first-run scenario shows that, following only on-screen text, a suggestion is on screen within 60 seconds on the fake.
4. The starter document is added to the Markdown round-trip fixtures and passes.

**Out of scope.** README, onboarding UI.

### QA-1 · Core-flow e2e on the fake

- Status: Done
- Area: QA · Thinking: high · Council: skeptic, engineer
- Depends on: ENG-5 · Estimate: 25 m
- Read first: SPEC §2.3, §3.3, §7
- Owns: `e2e/**` except `e2e/smoke.spec.ts` and `e2e/first-run.spec.ts`, the Playwright configuration

**Definition.** The automated proof that the whole flow works with no key and no network to a provider. This is the card's acceptance check.

**Acceptance criteria**

1. The suite runs against the app started with the fake provider. A request interceptor fails the test on any call to an Anthropic or OpenRouter host.
2. Scenarios: accept; reject; refine over two turns; stale (edit the passage while pending, Apply disabled, regenerate, accept); one typed failure with retry; reload restores the document.
   - ENG-H2b naming note: the disabled button is **Accept**.
3. Every scenario asserts the document text, and asserts it is unchanged while a suggestion is pending.
4. `npm run e2e` finishes in under 90 seconds locally, with three consecutive green runs recorded in the report.
5. `npm run gate` includes the suite.

**Out of scope.** Real providers, visual regression.

---

## Card 2 — Required before submission: OpenRouter adapter

- **Depends on:** card 1 accepted.
- **Estimate:** 50 m.
- **Ships:** the OpenRouter generator.
- **Acceptance check:** switching `SUGGESTION_PROVIDER` between `claude` and `openrouter` needs no source change; the shared contract suite is green for both adapters with mocked HTTP; and one real suggestion completes through OpenRouter with Chiri's provided key, placed in `.env.local` by the project owner, with output that shows provider, model, result and token usage and never the key.
- **Status:** the adapter ships and the mocked checks pass. The owner deferred the live check on 1 December; on 3 December the lead verified a live GPT Luna suggestion through OpenRouter with Chiri's key.

### AI-3 · OpenRouter adapter

- Status: Done
- Area: AI · Thinking: high · Council: engineer, skeptic
- Depends on: ENG-2, ENG-3, AI-1 · Estimate: 35 m
- Read first: SPEC §1.4 D9, §4.4, §4.7, §4.8, §5.4, §5.5
- Owns: `src/adapters/outbound/suggestion/openrouter.ts`, its fixtures and tests, one registry line in `src/composition/server.ts`, the OpenRouter lines of `.env.example`

**Definition.** The second real generator behind the same port, speaking OpenRouter's own chat-completions API, so that changing provider is configuration.

**Acceptance criteria**

1. `openrouter.ts` implements the port with a plain injected `fetch`, JSON-schema structured output, and routing restricted to providers that honour it. The model slug comes from `OPENROUTER_MODEL`, with no default in code.
2. `suggestionGeneratorContract` passes with OpenRouter-shaped fixtures for the same scenarios as AI-2, including a failure reported inside a 200 response if the documentation shows that can happen.
3. The diff is confined to the owned paths.
4. A missing key returns 503 `GeneratorMisconfigured`; the sentinel-key test of AI-2 passes for this adapter.
5. `npm run ai:check` works with the provider set to `openrouter`.
6. `.env.example` documents a model slug verified against OpenRouter's current model list; the lookup is in the documentation list.

**Out of scope.** UI changes, other providers.

### QA-2 · Provider switch and live-check runbook

- Status: Done
- Area: QA · Thinking: medium · Council: skeptic, engineer
- Depends on: AI-3 · Estimate: 15 m
- Read first: SPEC §4.8, §5.7, §6
- Owns: `docs/live-checks.md`

**Definition.** Prove without any key that switching provider is configuration only, and write the exact runbook for the two live checks, which are run by hand where the keys live.

**Acceptance criteria**

1. `docs/live-checks.md` gives the exact commands for the Claude and OpenRouter live checks, what a pass looks like, and how to confirm keys are set without printing them.
2. With each provider value and no key, the app starts and the route returns the documented result: the fake's suggestion, or 503 `GeneratorMisconfigured`. `git status` stays clean throughout.
3. The e2e suite is green on the fake after switching back.
4. The report lists what the live run must show: provider, model, pass, token usage, and no key material.

**Out of scope.** Running the live checks; that is the card's acceptance check.

### AI-5 · OpenRouter live: GPT Luna and measured effort

- Status: Done
- Area: AI · Thinking: max · Council: engineer, skeptic (two passes)
- Owns: `src/adapters/outbound/suggestion/{openrouter.ts,prices.ts,README.md}`, their tests, `.env.example`, the named `README.md` and `SPEC.md` sections, this card, and only the optional fixture signal below.

**Definition.** Keep the existing OpenRouter adapter, use GPT Luna as the example, and pick its effort from a lead-run comparison of fixture passes and token use.

**Acceptance criteria**

1. Use `openai/gpt-6-luna` in every OpenRouter example; the model stays required, without a code default.
2. Optional `OPENROUTER_EFFORT` sends only `reasoning.effort`. Preserve the exact body when unset, report unknown values as misconfiguration, and cover all three paths with mocks.
3. The lead alone runs the sixteen fixtures twice per configuration at the supplied head, with at most four configurations plus one follow-up of at most two if needed.
4. Find the most passes; within one case of that best, choose the fewest output tokens, then lower median latency. Comment the example choice; leave it unset if no effort beats unset.
5. Date the README's model and effort comparisons with sample size, USD per 1,000 suggestions, tokens, latency, repeat instructions and limits. Keep the 1 December deferral and record the 3 December live run. Update SPEC and card status.
6. Add dated OpenRouter list rates for GPT Luna and Claude Haiku 5.5; reported cost still wins.
7. Keep the prompt and expectations unchanged except a `spelling-only` `reasonSignal` phrase justified by a recorded correct rationale. Report the phrase and rationale; never rescore by hand.
8. Gate, secret scan and mock eval pass with before/after counts and no removed, skipped or loosened tests.

**Out of scope.** A second adapter, shared base, composition changes, other providers, new dependencies or paid calls by the worker.

### ENG-11 · Choose the model in the editor

- Status: Done
- Area: Engineering · Thinking: max · Council: engineer, skeptic, experience (two passes)
- Owns: model request/response, suggestion port/use case and adapters, HTTP handlers/route and composition, editor model menu, choice and pending attribution, their tests, and these provider documents.

**Definition.** A writer can choose among models the server owner has offered, without changing another writer's choice, an outstanding request or a pending edit.

**Acceptance criteria**

1. OpenRouter accepts `OPENROUTER_MODELS` with an optional effort per entry and the measured example. Without it offer the configured single model. Claude offers its configured model; Demo offers one.
2. The generator port and use case list offers default first and carry the choice through every adapter. Keep the architecture check green.
3. An optional bounded request id selects only an offered model; refuse any other before a paid call without echo. Preserve the default request body. Name the serving model in the reply.
4. `GET /api/models` gives the provider label, identifiers, display names and default; no secrets, catalogue fetch or provider switching.
5. With multiple offers, reuse Theme's radio menu and keyboard/focus behavior in the provider chip; at 1280 and 360 px the masthead does not grow. One offer keeps the plain chip.
6. Persist the choice per browser and fall back quietly when removed. Submit, Refine and Regenerate use their own send-time choice; no effect on existing suggestions or other writers.
7. Name the model on the pending bar for sighted and screen-reader users, without another row.
8. Keep demo appearance, existing tests, eval script/format, prompts and fixture expectations unchanged.
9. Test parsing, malformed config, default/refusal and the route; repeat each new demo/HTTP-stubbed browser case 20 times alone (keyboard selection, request body, reload and attribution).
10. The lead alone samples two selected models with the owner's key at the supplied commit.
11. Update the README, `.env.example`, SPEC port/request/route/config, adapter README and ticket.
12. Loaded-host gate, secret scan and mock eval pass with before/after counts; no deleted, skipped or loosened tests.

**Out of scope.** Presence, storage, session rules, redesign, new dependencies, fetching the provider catalogue and worker-paid calls. DSN-6 owns the final menu design.

### DSN-6 · Finish the model menu

- Status: Done
- Area: Design · Thinking: max · Council: experience, skeptic (two passes)
- Depends on: ENG-11
- Owns: model menu, its masthead and byline presentation, model copy, design tokens/styles, tests and captures, SPEC/design/journey lines. Approved exception: remember the displayed name with the choice and strengthen the failed-discovery test; older choices still work.

**Definition.** Make the model easy to find and to choose, without taking space or emphasis from the manuscript.

**Acceptance criteria**

1. The current name and chevron read as a button, with Theme's keyboard, hover, press and focus states in every look.
2. Rows distinguish measured models with short notes from the README trial, tied to the models measured, not to the order or settings of the offered list. Unmeasured names have no note.
3. The serving model is a secondary byline on pending and out-of-date bars, still read with the reason or notice, and never a raw identifier.
4. The title, model, save state, Theme and presence keep the masthead's height at 1280 and 360 px even with the longest name.
5. The open list works like Theme, with the current choice checked, focus returning on Enter or Esc, and one polite announcement per change.
6. Demo and single-model badges stay as before.
7. New copy is plain, short and in SPEC §3.7.
8. Capture the button, open list and a suggestion in each look at both widths. Exercise real keys and pointer on demo with stubbed models; repeat each new browser case 20 times alone. Preserve ENG-11 checks except the approved stricter assertion, and keep the demo Theme Tab walk.
9. Update SPEC, design.md and the journey and its walk, with no drift or README changes.
10. Loaded-host gate, secret scan and build pass; report before/after counts.

**Guardrails.** No change to model discovery, request or suggestion rules, presence or storage. No new dependency, icon library or font; no paid calls. No deleted, skipped or weakened tests. Apply Hallmark and ponytail, with a fresh reviewer and the two council passes before landing.

---

## Submission gate

Was to pass before cards 3 and 4 started; the owner opened them first. Estimate: 45 m.

Final verification, run by the project lead:

- A fresh clone passes `npm ci` and `npm run gate` with no `.env.local`.
- The README meets every item of the assessment's submission list.
- Follow `ai-sessions/README.md` in order: collect, scan, mask, index and verify. Stage only the verified files and run `npm run secret-scan` again. The scan knows the account's email and connected services' labels only as the private list spells them, so separately count each in the masked folder ignoring case and with `%40` for `@`, printing numbers only. Every count must be zero. The session files are the last commit before publication.
- The README's history line and risk numbers are measured again at the published head, and its links checked.
- The repository is pushed.

### PRD-2 · README

- Status: Done
- Area: Product · Thinking: medium · Council: experience, skeptic
- Depends on: ENG-5 · Estimate: 20 m
- Read first: SPEC §1, §2, §4.8, §10
- Owns: `README.md`

**Definition.** The document a reviewer reads first: how to run it, what was built, and what would be done differently.

**Acceptance criteria**

1. A new reader gets the app running from the README alone in at most five steps, in demo mode with no key, and then with either provider.
2. It covers what was built: the flow, and the architecture in one short diagram or list.
3. It covers the trade-offs and what was left out on purpose, matching SPEC §2.5.
4. It covers what would be done differently with more time.
5. It says how AI was used: spec first, teams, council, evaluation sequence, and where the raw sessions are.
6. Every command in it was run and works.

**Out of scope.** Marketing copy, screenshots beyond one.

### PRD-2b · README and documents true to the final product

- Status: Done
- Area: Product · Thinking: max · Council: experience, skeptic
- Definition: check the one-page README against the running demo and the repository, including clipboard behaviour, limits, recorded model checks and how AI was used.
- Acceptance: correct the starter’s key hint and retake the 1280 px demo picture; record the sixteen Claude fixture lines; correct only outdated spec and board wording. A fresh reader checks each claim and command in a clean copy. Gate, secret scan and test counts pass without a paid call or a change to app behaviour.

### PRD-J1 · The user journey, written down and walked by a test

- Status: Done
- Area: Product / QA · Thinking: max · Council: experience, skeptic (two passes)
- Owns: `docs/user-journey.md`, `e2e/user-journey.spec.ts`, `tests/docs/user-journey.test.ts`, one README sentence, line 10 of the definition of done and this entry.
- Definition: write the whole flow as steps the owner can follow in demo mode, each with a stable identifier and the product’s own words, and bind every step to a browser test so that a regression names the step it broke.
- Acceptance: each sentence verified in the running app (development, and the production build for saving); one browser test per stage with one named step per identifier, on the demo provider; a unit test that fails when the document and the walk disagree; a table from stage to tests; the walk shown to catch a changed label and a dead Accept. Gate and secret scan pass with no existing test or application code changed.

### QA-3 · Submission tooling

- Status: Done
- Follow-up (QA-3d): Done — collect selected files from shared session folders.
- Area: QA · Thinking: medium · Council: skeptic, engineer
- Depends on: — · Estimate: 25 m
- Read first: SPEC §1.3, §6, §10.5
- Owns: `scripts/secret-scan.*`, `scripts/collect-ai-sessions.*`, `ai-sessions/README.md`, `ai-sessions/SOURCES.md`

**Definition.** Everything that must be true before the link is sent.

**Acceptance criteria**

1. `npm run secret-scan` streams tracked files and all session files; credentials and private keys fail the scan. Hits show only the path, line and pattern.
2. Explicit `--mask ai-sessions` replaces only secret bytes inside the archive and records file and pattern names in `MASKED.md`.
3. `npm run collect-sessions` expands the sources in `SOURCES.md`, copies recursively without changing the originals, verifies SHA-256, writes a deterministic manifest and runs the scan. Repeating it is safe.
4. `ai-sessions/README.md` explains the raw files, collection, checksum verification and the masking exception.
5. Temporary-folder tests prove detection without disclosure, byte-preserving masking, wildcard and nested collection, checksums and repeatability.

**Out of scope.** Creating the remote repository or pushing; both need the project owner's word.

### QA-3e · Keys after escaped output boundaries

- Status: Done
- Area: QA · Depends on: QA-3 · Council: skeptic, engineer (two passes)
- Owns: `scripts/secret-scan.mjs`, `tests/scripts/submission.test.mjs`, `ai-sessions/README.md` and this entry.
- Acceptance: (1) test all eight token kinds in JSONL and plain output, including nested escapes; (2) mask only the key bytes, preserving valid JSON; (3) keep ordinary embedded generic `sk-` runs quiet, but accept both provider prefixes anywhere; (4) leave the other five token matchers unchanged; (5) keep streaming, within 2× baseline on 100 MB of long base64url lines; (6) gate and secret scan pass without weakening tests; (7) cover command-output, URL-percent and terminal escapes, detect armored PGP private key blocks, bound incomplete blocks to their JSON string or plain-text body, and document that masking replaces every reported match.
- Guardrails: synthetic data only; never inspect real sessions or print matched text. No dependencies, collection or application changes.

### SUB-1 · Session masking and navigation

- Status: Done · The original publication format and guide are superseded by SUB-2.
- Area: QA · Depends on: QA-3e · Council: skeptic, engineer (two passes)
- Owns: `scripts/**`, `tests/scripts/**`, `ai-sessions/README.md`, `ai-sessions/SOURCES.md`, the script entries in `package.json`, `.gitignore`, the README's sentence on the sessions and this entry.
- Acceptance: mask home paths outside the project's folders, account and organization identifiers and the lead's private list; record kinds and counts in `MASKED.md`; verify against the manifest and provide a guide. Made-up data only, in throwaway folders; gate and secret scan pass.
- Guardrails: never copy session text; no dependency, remote operation or application change; credential detection unchanged.

### SUB-2 · Prepare to commit the raw session files

- Status: Done
- Area: QA · Depends on: SUB-1 · One fresh-context review; council deferred to the final audit on main.
- Owns: session and scan scripts, `tests/scripts/`, `ai-sessions/{README,SOURCES}.md`, the submission lines in README, SPEC and KANBAN, `.gitignore`, the session byte rule in `.gitattributes`, removal of the pack alias and the exact lint, TypeScript, Vitest and Next exclusions.
- Definition: the assessed session files will be committed raw under `ai-sessions/` in the last commit before publication. This ticket prepares and rehearses the process without committing any session on the ticket branch.
- Acceptance: (1) Git tracks each original path under its source folder and ignores the private list; (2) unchanged bytes apart from masking, list files over 50 MiB and refuse any over 100 MiB; (3) keep masking rules, kinds/counts and post-mask checksums, with zero scan hits; (4) enumerate project sources including helpers and saved tool results, exclude or escalate ambiguous sources; (5) `GUIDE.md` is an index only, with metadata, owner line numbers and directly matched commits; (6) exclude sessions from lint, typecheck, unit/browser discovery, Next and Docker; (7) time the scan and gate's check step on the loaded tree before and after, escalate any scan over 60 seconds; (8) private scratch rehearsal stages the masked files, measures file/pack/clone sizes and times, then removes the copy; (9) script tests cover the tracked layout, size checks, private list and no-op reruns; (10) update the publication docs; (11) loaded-host gate and secret scan pass with no test loss.
- Guardrails: original session files read-only; never disclose content or private-list values; no dependencies, push, remote creation, history rewrite or real session commit on this branch.

---

## Quality round

### FOCUS-1 · The selection steers the suggestion

- Status: Done
- Area: Tech / AI · Council: engineer, experience, skeptic (two passes)
- Acceptance: carry a bounded optional plain-text `focus` from a partial selection through the session, POST and generator. Refine, Regenerate and Retry keep it. Treat it as data in the shared prompt, scope demo rules to overlapping sentences and distinguish the focus while asking and reviewing in both themes. Prove the starter’s second sentence and two focused fixtures (including repeated text); gate and secret scan pass without weakening existing tests.
- Guardrails: the focus is a hint, not a second target. No Markdown offset mapping, change to stale/diff/apply, provider-specific handling or automated paid call. See SPEC §§2.3, 3.1, 4.2, 4.4, 4.6, 5.1.

### ENG-H1 · Engineering hardening

- Status: Done
- Area: Tech · Council: engineer, skeptic · Depends on: submission gate
- Definition: audit and fix correctness, durability, performance and layer boundaries in the non-AI, non-presentation editor and HTTP path. No new features.
- Acceptance: file/line/case, severity and disposition for each finding; red/green regressions for each must/should fix; fixtures for fence and literal-heading reloads; record any contract changes and `src/`/`tests/` line counts. Gate and secret scan pass without skipping, deleting or weakening tests.
- Guardrails: ENG-H1 owns engineering source/tests, new browser specs and the Claude source-list line only; measure before optimizing. Shared evaluation sequence and definition of done apply.

### ENG-H2a · Markdown in and out, faithful accepts

- Status: Done
- Area: Tech · Council: engineer, skeptic (two passes)
- Acceptance: plain Markdown paste builds the supported blocks and marks; copy exposes canonical Markdown plus rich HTML. Empty and adjacent-list accepts survive reload with identical bytes, shape and revision. Preview marks exclude shared spaces and preserve closing punctuation; inserted links are inert until accepted.
- Guardrails: use the editor’s Markdown manager and schema; keep changes scoped and undoable. Domain, requests, sessions and round-trip fixtures stay unchanged. Reproduce each finding, run the gate and secret scan, and report the `src/` line counts.

### ENG-H4 · Markdown fidelity on paste, save and reload

- Status: Done
- Area: Tech · Council: engineer, experience, skeptic (two passes)
- Acceptance: keep task markers visible in lists and unsupported HTML visible as text. Join prose wraps, preserve hard breaks and escape literal block prefixes. Stored bytes, document shape, revision and exact suggestion ranges survive reload; code, tables, links and accepted list boundaries keep their bytes. Improve angle-bracket spelling only if it needs a small render hook.
- Guardrails: shared Markdown parse/render hooks only; no clipboard, schema, dependency or stale-rule changes. Prove the fixes in unit and browser regressions; gate and secret scan pass.

### AI-Q1 · Scoped edit quality and live evaluation

- Status: Done
- Area: AI · Council: engineer, skeptic (two passes)
- Owns: suggestion adapters, their tests and fixtures, `scripts/ai-check.ts`, `docs/live-checks.md`, the AI rows of SPEC §4.8 and §5.

**Definition.** Make a bounded, voice- and language-preserving Markdown edit provable in demo mode and inspectable on either real provider, without automated paid calls or changes to the port or HTTP contract.

**Acceptance.** (1) A file/line review and SPEC §5 requirement/test table. (2) Mocked HTTP or fixture regressions for fixes. (3) At least six distinct new structural fixtures. (4) Dated provider parameters and response handling. (5) One-fixture `--only` and decoded, credential-guarded `--show`. (6) Distinguish owner-run live evidence from reasoned changes. (7) Gate and secret scan pass; passing-test count does not drop.

### AI-Q2 · The demo follows its own first-run script

- Status: Done
- Area: AI · Council: engineer, experience, skeptic (two passes)
- Definition: make the shipped starter, quick actions and both Refine examples work without a key. Keep README step 3 (`A number of` → `Several`) true.
- Acceptance: each quick action proposes an edit on either route; cursor drafts differ, and focused Improve and Shorten differ within each starter sentence. Both “shorter” and “more formal” revise Improve. Give truthful reasons and preserve code, links and fences. One instruction paragraph names the AI co-author, controls and Undo. Both routes pass Improve → shorter → more formal → Accept (+1 revision) → Undo. Gate, starter round-trip and secret scan pass with no lost tests.
- Guardrails: deterministic demo rules only; no dependency, real-provider, contract, session, stale-rule or README change.

### DSN-P1 · Visual polish

- Status: Done
- Area: design · Thinking: maximum · Council: experience, skeptic (two passes)
- Definition: make the writing surface and its tracked changes feel like one carefully typeset proof sheet. Presentation only; no new features, data paths or runtime dependencies. The only new copy is the two keyboard hints in SPEC §3.7.
- Acceptance: (1) paired idle/prompting/generating/pending/stale/failed/no-change captures at 1280px and idle/prompting/pending at 360px in both themes; (2) unchanged behaviour, copy and existing tests; (3) measured mark and text contrast plus non-colour cues; (4) visible control focus, ≥24px targets and keyboard flow; (5) short state transitions, only the live-request indicator repeats, and tested zero reduced motion; (6) app-scope Hallmark audit with only the recorded caret exception; (7) local assets; (8) title, favicon and no overflow at 360/1280/1920px; (9) design, tokens and SPEC §3 agree; (10) passing gate and secret scan with no loss of tests.
- Approved exceptions to (2): two mono key hints; one positioned click in the regenerate scenario (the `End` key and every assertion stay); the smoke test now requires exact visible wordmark text and no heading in the banner, reserving H1 for the document. No other existing browser test changes.
- Owns: `src/design/**`, editor styling and presentational markup, `src/app/layout.tsx` and icon, `tests/design/**`, `design.md`, SPEC §3 and this entry. Screenshots and review evidence stay outside the repository.

### ENG-H2b · Nothing silent: feedback, keys, first paint and setup

- Status: Done
- Area: Tech · Council: engineer, experience, skeptic (two passes)
- Definition: keep the writing session usable and explain each action, from opening the page to retrying a scoped suggestion.
- Acceptance: unobstructed phone controls and a persistent selection Ask in development; page-wide shortcuts; in-memory editing when storage cannot open; visible target and first change; start caret and truthful first paint; notices clear on edit; rephrase in place and omit inapplicable actions; normalized provider badges and accurate copy documentation. Browser and unit regressions, gate and secret scan; no new dependencies, design or stale-rule change.

### ENG-H3 · Paste from an editor, copy the selection, and explain no change

- Status: Done
- Area: Tech · Council: engineer, experience, skeptic (two passes)
- Acceptance: VS Code Markdown/plaintext and styled text (only `div`, `span`, `br` in the HTML body) paste as Markdown. Code modes and structured HTML keep their rich path, and malformed metadata does not throw. Part of one block copies as inline Markdown, whole or multiple blocks as canonical Markdown, and text selected inside code as literal code. Empty targets and repeated demo selections in plain prose explain what to do next. Formatted targets keep the generic demo reason.
- Guardrails: keep the HTML clipboard format, real request failures, model path, session and stale rules unchanged. Browser and unit regressions, gate and secret scan; no new dependency.

### DSN-P2 · Keep the proof and the decision in view

- Status: Done
- Area: design · Council: experience, skeptic (two passes)
- Acceptance: (1) compact, fully readable phone save warnings; (2) a reachable desktop bar from the first change of a 31-block target to its end; (3) visible selected and unselected proof in both themes (tint ≥1.2:1, ink ≥7:1, ordinary selection ≥3:1); (4) full-height bracketed block insertions; (5) ≥50 visible Refine characters at 1280px, with a short reason beside the decisions or a longer one above both; (6) ≤24px movement between prompt, working and pending on the starter’s short demo; (7) coarse-pointer decisions on one row without key hints; (8) the Refine placeholder stays unselected; (9) paired captures, Hallmark app audit, gate and secret scan.
- Guardrails: presentation and regression tests, plus the lower reading edge in `suggestion/flow.ts` `reveal()` so the bar cannot cover the first change. Preserve the phone dock, keyboard order, motion preference, copy and stale rule; no new dependencies or image in the repository.

### ENG-H5 · The diff marks whole words

- Status: Done
- Area: Tech · Council: engineer, skeptic (two passes)
- Acceptance: slide equivalent pure insertions and deletions to whole-word edges, keeping sentence endings first and graphemes intact. Cover the seed-shelf selection → Improve → shorter in the editor and both shift directions in unit tests; no change to Accept, stored Markdown, revisions or requests. Diff 1,300 list items in under 500 ms; gate and secret scan pass without weakening existing tests.
- Guardrails: presentation only, inside `words()`; inspect only the equal text at the edges. Word slides cross only basic-plane letters, digits, whitespace and punctuation; complex graphemes keep their existing placement. Keep `simplifyChanges`, with no new dependency.

### DSN-P3 · The Ask button says what it is

- Status: Done
- Area: design · Council: experience, skeptic (two passes)
- Acceptance: the floating button drops its caret and reads **Ask AI**, with the tooltip “Ask the AI co-author to edit the selected text”, an accessible name equal to that label and a printed `Ctrl/⌘ K` hint, hidden on a coarse pointer and declared for both modifiers in `aria-keyshortcuts`, after Control K and Command K were proven on macOS with a selection and with a cursor. The submit button in the bar keeps **Ask**. The starter, README, SPEC §§2.3, 3.7 and 3.8 and the test that finds the button by name use the new label, and two browser tests guard the label, tooltip, shortcut and hidden hint. Placement stays: no menu option keeps the button off neighbouring text without covering the selection.
- Folded in from the final validation: `reveal()` also brings the last line of a pending change above the bar when the whole change fits, proven by one browser scenario; the README names the demo’s sentence-level selection and what text copied from a rendered page loses.
- Guardrails: what the button says and shows only; a later design ticket owns the look. The shortcut handler, prompt bar, session and stale rule are unchanged.

### ENG-H6 · Code in numbered steps keeps its bytes, and four more Markdown shapes

- Status: Done
- Area: Tech · Council: engineer, skeptic (two passes)
- Acceptance: code in numbered steps (`1.`, `1)`, nested, indented, tabs) reads as written on paste and keeps stored bytes and revision over three reloads; code sits innermost inside a link, bold, italic or strikethrough on paste, load, accept and rich paste; a paste after a code span's end is Markdown; image addresses stay text, also in lists, quotes and badge lines; part of a text table copies with line ends; opening a document never writes. Gate and secret scan pass without weakening tests.
- Guardrails: Markdown parse and render hooks, the paste and copy handlers and the opening baseline only; no dependency, no patch to Tiptap, no change to the write barrier or tab-conflict logic.

### ENG-S1 · A suggestion survives edits outside its passage

- Status: Done
- Area: Tech · Council: engineer, experience, skeptic (two passes)
- Acceptance: a pending or in-flight suggestion is carried onto the current revision while the Markdown of its passage, wherever the passage has moved, is byte for byte its `original` (`carrySuggestion`, with unit tests). Editing, joining, splitting or deleting the passage still makes it stale or closes it. Accept saves the writer's edits first, applies exactly the preview on top, and one undo takes back only the acceptance. Refine and Regenerate send the current document, its revision and the present target; the focus stays marked. The notice reads "This passage changed since the suggestion was made."; SPEC §3.7, §9.3, D12 and the README agree. Browser scenarios for each case; gate and secret scan pass.
- Guardrails: the rule ignores who made the edit. Saving, the tab-conflict rule, the write barrier and the exit save are unchanged. No rebasing, merging, automatic apply or new dependency.

### AI-E1 · Measure every suggestion: what it costs, how long it takes, and whether it is any good

- Status: Done
- Area: AI · Council: engineer, skeptic (two passes)
- Owns: the generator port and `requestSuggestion`, `src/adapters/outbound/suggestion/**`, `src/adapters/inbound/http/**`, `src/composition/server.ts`, `scripts/eval.ts` (formerly `scripts/ai-check.ts`), `tests/fixtures/ai/**` and the eval tests, the `eval` script, `docs/live-checks.md`, `docs/eval-rubric.md`, `docs/eval/**`, the README evaluation section, SPEC §5 and this entry.
- Acceptance: (1) every request that reaches a generator writes exactly one usage record, on success and every failure, with provider, serving model, scope, action, outcome, latency from Effect's `Clock`, tokens and estimated cost; unreported values are `unavailable`, never 0, and a failed paid call keeps its tokens. (2) Each adapter maps its own usage, including Claude's serving model and cache tokens and OpenRouter's reported cost; domain and application stay provider-blind. (3) One price table with sources and the date read; an unknown model or an unpriced token class is `unavailable`; a reported cost wins and is labelled; exact unit tests. (4) The record is one JSON line through Effect's logger and holds nothing private, proven with markers in the document, instruction and history. (5) Nine synthetic eval fixtures cover selections, whole documents, refinements, Markdown structure and facts, each with expectations for instruction adherence, fact preservation and Markdown preservation; the sixteen contract fixtures stay. (6) Hard checks in the gate on the fake for every eval fixture: apply changes only the target, a request stores nothing and only Accept does, an edited passage is refused. (7) Deterministic scorers per dimension and a three-question human rubric, reported as not scored until a person scores. (8) `npm run eval` is the mock run, `--live` the paid one, folding in `ai:check`. (9) A README evaluation section with mock and live results labelled, sample sizes, no percentile and one trade-off. (10) Cost per accepted edit and the separate rates documented in SPEC §5.9, not invented. (11) Gate and secret scan pass with every browser test, and counts before and after.
- Later, production only: report Accept, Reject and Refine from the browser; acceptance, rejection and refinement rates; cost per accepted edit as the usage records' spend over a period divided by the edits accepted in it; a latency percentile once enough calls exist.
- Guardrails: no dashboard, analytics vendor, database, file sink, new endpoint, port or dependency; the browser response is unchanged; nothing automated calls a paid API; no provider comparison.

### DSN-T1 · A beautiful editor: a taste pass and themes

- Status: Done
- Area: design · Method: taste skill, audit first · Council: experience, skeptic (two passes)
- Definition: redraw the action bar's frame as one deliberate shape, finish every control state, and let the writer choose a theme. Same controls, order, words and behaviour; the only new copy is the Theme label and the five theme names in SPEC §3.7.
- Acceptance: (1) an audit of every surface in both existing themes at 1280px and 360px, with the taste skill's design read and dials; (2) the bar's frame before and after at 2x: an even slip tied to its passage by one pen line in the margin, and on a phone a dock with one pen edge; (3) rest, hover, pressed, focus and off for every control, with one stated rule each for spacing, corners and shadow; (4) a Theme menu in the masthead (System, Paper, Slate, Newsprint, Lamplight), remembered in this browser under its own key, applied before the first paint, kept for the visit when storage is blocked, operable by keyboard, and no taller masthead at 360px with room for a second menu; (5) the contrast and selection floors computed for every theme; (6) no existing test changed in behaviour, gate and secret scan pass; (7) `design.md`, SPEC §3 and the README picture agree with what ships.
- Guardrails: no dependency, icon library, web font or image generation; nothing in `src/domain` or `src/application`; the stale rule, the session, the Markdown layer and the product's other copy stay as they were. Owns `src/design/**`, the editor's style sheets, the masthead markup and its theme module, `src/app/layout.tsx` for the first-paint script, their tests, `design.md`, SPEC §3 and this entry. Screenshots and review evidence stay outside the repository.

### ENG-H8 · A heading's trailing number signs and a link address with spaces survive a reload

- Status: Done
- Area: Tech · Council: engineer, skeptic (two passes)
- Acceptance: a heading whose text ends in a space and number signs ("C# ##", "Issue #"), typed or pasted, is stored with that run escaped (`# C# \##`) and reloads with the same text; pasted Markdown with a real closing sequence reads as before. A link address with a space, typed as `[text](<address>)`, pasted as that Markdown or pasted as rich HTML, is stored between angle brackets with `\`, `<` and `>` escaped, and reloads and copies as the same link. Round-trip and browser tests fail on main; opening never writes; gate and secret scan pass.
- Guardrails: Markdown render hooks and the typed-link rule in `markdown/extensions.ts` only, each with a `shortcut:` note naming Tiptap 3.35.1's behaviour, plus one README limits sentence on typed links; no dependency, no Tiptap patch, no change to paste, copy, storage or the suggestion flow. Asked for during review: the Markdown browser tests' `propose()` helper waits for the scripted reply before it checks the session state.

### ENG-H7 · The suggestion flow and the keyboard: six defects reviewers wrote down

- Status: Done
- Area: Tech · Council: engineer, experience, skeptic (two passes) · From DSN-P3's open decisions 4, 5 and 7 and ENG-S1's open decisions 2 and 4
- Acceptance: (1) Ctrl/⌘ K keeps its default prevented while saving is blocked and nothing is open, so a Mac's Control K never deletes to the end of the paragraph; (2) with text selected, the next Tab stop is **Ask AI**, also after the menu's plugin registers again; (3) both reveal rules measure the bar where it comes to rest, so a reason that wraps never covers the first changed line; (4) a reply that finds the writer typing outside the passage leaves the page where it is, is announced, and offers **Show change**; one that finds the writer where they asked is revealed as before; (5) a passage that is gone gets its own notice, "The text this suggestion was for is gone."; (6) while saving is blocked, Accept, Refine, Regenerate and Try again wait, disabled, under "Saving is blocked; see the notice at the top.", and come back once saving works; a save that fails under them closes nothing. SPEC §3.7 and the user journey (J6.5, new J9.7, J10.8, J10.9) agree. Gate, secret scan and five browser runs pass.
- Guardrails: no dependency; the Markdown modules, storage adapters and the out-of-date rule are unchanged; one CSS rule seats **Show change**; a prompt still closes when its own save fails.

### ENG-R1 · Readability pass: the code a reviewer meets

- Status: Done
- Area: Tech · Council: engineer, skeptic (two passes) · From VAL-7 section 4
- Acceptance: each attempt in `domain/session.ts` has one property per line; in both provider adapters the `return` after a long condition gets its own line, one comment names the threat behind refusing a draft that holds the key, and one says why usage comes back with the draft; `suggestion/flow.ts` gains a header giving the flow's order and what each piece of its state is for, and Accept's range-and-save computation becomes `suggestionToSave`; the demo generator gains a four-line header and declares `offset` before the closure that reads it; `words()` in `decorations.ts` gains a header; every owned source and script line over 160 characters is wrapped by hand (44 to 9; the rest are prompt text, GUIDE.md lines and patterns). No behaviour change: unit and browser counts equal before and after, gate and secret scan pass, three browser runs in a row.
- Guardrails: comments, line breaks and the one extraction only, in `src/domain`, the outbound adapters, the editor's `suggestion/` and `markdown/` folders, the HTTP adapter and `scripts/`; no formatter, lint rule, renamed export, moved file or test change.

### PRD-R1 · The README a reviewer reads, and every document telling the truth

- Status: Done
- Area: Product · Council: experience, skeptic (two passes) · From the reviewer's-eye read (VAL-7)
- Acceptance: the README says what the owner decided and when, what the agents did and how to check both, and glosses Pi, ponytail, hallmark, the taste skill, the council, Firstmate and the worktree pool; a short reflection and a map of what to read replace the roadmap; three risks are named, not fixed; the history and time statement rest on `git log` and the session guide; the gate's runtime, demo mode's `noop` and `fail:` instructions and the Markdown limits ENG-H6 and ENG-H8 left are stated, and `engines` and `.nvmrc` back Node.js 24. SPEC and KANBAN lines made false by the narrowed out-of-date rule, session publication or landed work are corrected. The README stays within about ten per cent of its length, its links resolve (the session guide's once publishing generates it), and gate and secret scan pass.
- Guardrails: owns README.md, SPEC.md, KANBAN.md, `ai-sessions/README.md` (only a false sentence), package.json's `engines` and `.nvmrc`. No source, test or generated session file; SPEC 9.3, 9.4 and card 4's tickets change only for the out-of-date rule; nothing private is quoted; history is never rewritten.

### DSN-P4 · The controls around a suggestion, placed with care

- Status: Done
- Area: design · Method: taste skill, audit first · Council: experience, skeptic (two passes) · From DSN-P3's open decision 6, DSN-T1's open decision 3 and ENG-H7's open decisions 2 and 3
- Acceptance: (1) **Ask AI** floats in the margin level with the first selected line (on the desk past the sheet's edge, in the sheet's own margin as the window narrows) and covers none of the document's glyphs at 1280px in every theme, for the owner's selection, README's "A number of", a heading and a list; on a phone it stays in reach, below the selection when the masthead is in the way, and covers none of the selected words; one Tab stop, name, tooltip and hint unchanged. (2) **Show change** leads the decisions on their row and is offered only while a quiet reply's change is out of view, judged as the bar takes its shape, after each scroll and after it is pressed, and goes once the change has been in view; keyboard focus on it returns to the Refine field, a pointer's to the bar. (3) A field that is off is its paper veiled in ink, greyed in light and dark themes alike, its words at 4.5:1 in every theme. (4) Captures before and after in six looks at 1280 and 360px, contrast, keyboard walk-through; J3.1 and J10.8 and their walk. (5) Gate, secret scan, three browser runs, counts before and after.
- Guardrails: `suggestion/controls.tsx`, `suggestion/suggestion.module.css`, the off-field rule in `base.css`, design.md, the journey and the browser tests they change; no dependency, icon library or web font; `flow.ts` and `editor-surface.tsx` untouched; at the landing check, the two order rules in `editor-surface.module.css` that the decisions group left matching nothing were deleted.

### DSN-P5 · Ask AI in the sheet’s margin

- Status: Done
- Area: design · Method: taste skill, audit first · Council: experience, skeptic (two passes) · From the owner's 2026-12-02 request to move Ask AI into the margin
- Acceptance: (1) **Ask AI** is on the paper beside the first selected line at 1280, 1512 and 1728px, and wherever the sheet's margin can hold it, clear of the text. Its label is always visible; keep the printed shortcut where it fits, and keep it in the tooltip and accessible description. (2) Where the margin cannot fit the button, it sits above the selection or below it when the masthead is in the way; the phone dock is unchanged. (3) The writing measure stays fixed; show any change to the sheet margins before and after. (4) One Tab still reaches Ask AI; Ctrl/⌘ K still works; the visible focus ring and button contrast are checked in every look. (5) Placement tests cover all three desktop widths and keep the 360px test. No other test removed, skipped or weakened. (6) Capture before and after in every look, with a selection, at those four widths. (7) Update SPEC, design.md, J3.1 and its walk; keep `docs/suggestion.png` unless it shows the floating button. (8) Gate, secret scan and test counts before and after.
- Guardrails: owns the Ask AI anchor, button and styles, the sheet margin styles, the placement tests, the named docs and J3.1's walk. No change to the suggestion flow or bar, the masthead, Markdown modules or session scripts; no new dependency, icon library or web font.

### DSN-F1 · Final product walk: gestures, keys and the writer’s next step

- Status: Done
- Area: Design · Method: Hallmark app-screen audit and first-time production walk on the demo · Council: experience, skeptic (two passes)
- Definition: walk the thirteen-stage guide after the documents slip and margin Ask AI landed. At 1280px with a mouse and at 360px with touch, in light and dark, check selection, pending edits and scrolling, every §3.6 shortcut (Control and Meta), decision order, messages, printed hints and announcements. Stage 11 is human-only; do not call a model.
- Acceptance: (1) Report each finding’s area, severity, reproduction and fix commit or reason open. (2) Fix blockers and should-fix items within scope; test changed behaviour. (3) Update the guide and its browser walk together; pass their drift check. (4) Capture visible fixes before and after at both widths, measure contrast, and pass the rendered Hallmark app floor. (5) `npm run gate` and `npm run secret-scan` pass; show counts before and after. No test removed, skipped or weakened.
- Guardrails: editor UI, design system, starter instructions, design.md, SPEC §§2–3, README usage, journey, e2e and this entry only. Keep the seed-shelf example and list, providers, prompt, evaluator and Docker untouched. No dependency, icon library, web font or paid request. Report out-of-scope work rather than doing it.

### DSN-P6 · Ask AI beside an empty line

- Status: Done
- Area: Design · Method: taste, Hallmark app screen and full ponytail · Council: experience, skeptic (two passes) · From the owner's 2026-12-03 request for a small Google Docs-style affordance
- Definition: let the one existing Ask AI button discover the existing empty-line writing prompt, without adding anything to the manuscript or changing the suggestion flow.
- Acceptance: (1) After the caret rests on an empty top-level paragraph, the same button and hint appear in the sheet's right margin level with the line, clear of it, with the selection's narrow-window and phone fallbacks. (2) A pointer or one Tab then Enter opens the existing focused idea field on that line. (3) Typing hides it; Enter followed by a letter within 150 ms never shows it. No layout shift or scroll; no button while saving is blocked or a bar is open. The outlined empty-line button is quieter than the selection button. (4) Selection behavior and the lack of a button inside unselected text are unchanged. (5) Real keys and pointer cover a new last line, a blank between paragraphs, clicking Ask, fast typing and touch at 360 px. (6) Before/after captures of the blank line in six looks at 1280 and 360 px. (7) SPEC §§3.2, 3.3 and 3.6 and the journey with its matching walk and drift check. (8) Gate and secret scan with before/after counts; no test removed, skipped or loosened.
- Guardrails: the Ask AI rule, button and styles in `suggestion/controls.tsx` and `suggestion/suggestion.module.css`, the browser tests, SPEC, journey and this entry only. No flow, bar, prompt, provider, storage, documents slip or co-editing change; no new control, dependency, icon library or web font. Fake provider only.

### ENG-H9 · Ctrl/⌘ Enter only accepts, and the secret scan reads a long record

- Status: Done
- Area: Tech · Council: engineer, skeptic · From VAL-ENG-4's findings 1 and 5 and DSN-P4's open decision 3
- Acceptance: (1) while a bar is open, Ctrl/⌘ Enter accepts a pending suggestion and otherwise does nothing, never Tiptap's line break over the selection; browser tests, each red on main: while the co-author works with the asked words selected (text and revision unchanged, the reply lands pending), out of date, and failed; plain Enter in the bar's field still sends. (2) One record over 8 MiB holding a private-key header is reported and masked, also when it stops before its string closes, as a session copied mid-write can (that string is masked to the record's end): the scan walks JSON strings in order, one step per run or escape, not per character, in linear time; a test on made-up data assembled at run time. (3) `contrast.test.ts` pins muted ink on the veiled off field in every theme, reading the veil from `base.css`; the accent and the focus ring on `--desk` were already pinned at 3:1. (4) `package-lock.json` carries the `engines` field. (5) Gate, secret scan, three browser runs in a row, counts before and after.
- Guardrails: the key handler line in `suggestion/controls.tsx`, `scripts/secret-scan.mjs`, their tests, `tests/design/contrast.test.ts`, the lock's `engines` lines and the new browser tests; README, SPEC and docs belong to the documentation ticket; no dependency.
- Hand-off: for the documentation ticket, SPEC §3.6's Ctrl/⌘ Enter row can say that the key does nothing while any other bar is open (J2.4's "Ctrl/⌘ Enter leaves a code block" holds with no bar open), and README.md's first risk counts the secret scanner at 21 commits and 296 lines, now 26 and 303. For card 3's documents surface: while any bar is open, the page's capture listener takes Ctrl/⌘ Enter from every focused element, so a document link or a rename field would not get it; if the surface needs the key, narrow the non-pending case to keys pressed in the text, as the Tab rule does.

### ENG-H10 · The editor shell reads in one pass, Stay keeps the tab's history, and the guide credits each commit to its session

- Status: Done
- Area: Tech · Council: engineer, skeptic (two passes) · From VAL-REV-2's S2, S3, S4, N1, N2, N3, N6 and N7, and PRD-4's findings 2, 4, 5 and 6
- Acceptance: Stay after Forward returns the tab to the shown document's own history entry, so Back and Forward lead where they did; while the leave question is up the page stays where the writer was (`history.scrollRestoration = "manual"`); the wordmark is `aria-current="page"` where it leads nowhere. `EditorSurface` gains a header for the order of a move and its refs, the paste and copy handlers move unchanged into `markdown/clipboard.ts`, the lines over 160 characters are wrapped, and composition's storage readers move into the local-storage adapter. `npm run guide-sessions` lists each commit under the session whose own `git commit` line holds its subject, by time only when none does, and says so. From PRD-4: routine saves are not announced, but saving that works again after "Can't save" is, once; a refused store names its own reason in the header and the tab and leaves out the line about the browser that wrote them, the page title takes a hyphen and a description, and the missing sheet's heading takes the title weight. Each behaviour has a test that fails on main; gate, secret scan and three browser runs pass.
- Guardrails: no dependency; `suggestion/controls.tsx`, the scanner, README, SPEC and docs untouched; the documentation ticket takes risk 2's new line counts from the report.
- The guide's attribution by time was superseded by SUB-2; unmatched commits are omitted from the index.

### ENG-H11 · The phone dock and the stale strike

- Status: Done
- Area: Tech, with one look detail · Council: experience, skeptic (two passes) · From PRD-4's findings 1 and 7
- Acceptance: (1) on a phone, with the passage already fully on screen low down (360 × 740 with touch, and a 360px window with a mouse), a reply leaves the passage's last line above the docked bar, scrolling only by the overlap; desktop behaviour is unchanged; J10.4's walk gains that case, which fails on main, and J10.4 still reads true. (2) A stale deletion reads as a broken strike at 1x in every theme: the stale marks are dashed, apart from a live deletion's solid strike on its wash; captures before and after in six looks; colours unchanged. (3) Gate, secret scan, three green browser runs, counts before and after.
- Guardrails: the reveal rule in `suggestion/flow.ts`, the stale rule in `base.css`, J10.4 and its walk, new tests; authorised beside them, J6.1's sentence and walk and design.md's stale line now say dashed. No dependency; `controls.tsx`, `editor-surface.tsx`, composition, README.md and SPEC.md untouched.
- Hand-off: on a phone only a pending reply whose first change starts on screen is lifted. A failed bar is never revealed, nor is a suggestion that goes out of date while it waits; a reply that arrives out of date is revealed by the first-change rule but never lifted, so these docks can still cover the passage (out-of-date replies need only `flow.ts`, failed bars `controls.tsx` too). A reply whose first change starts below the window, and Show change for one, still bring the passage under the header rather than just above the dock: a design question for phones. On desktop the sticky bar can still cover a passage's unchanged last line (8px at 1280 × 520, as on main); the lift could count the passage's end there too. SPEC and README say nothing of the stale look or the dock's scroll.

### ENG-H12 · Soft lines, clear words and full targets on a phone

- Status: Done
- Area: Tech · Method: taste, Hallmark app screen and full ponytail · Council: experience, skeptic (two passes) · From VAL-UX1 findings 6–8 and the Theme focus note
- Definition: keep the blank-line cue on a truly empty opening block, keep Ask AI off the words next to an empty line, and finish the masthead's touch and focus behavior without redrawing it.
- Acceptance: (1) Shift+Enter keeps the full measure without a dash in a lone paragraph, lone title and paragraph after a title; a truly empty starter block keeps its cue. (2) On a 360px touch phone, first, middle and last empty lines get a 44px Ask AI target with its visible focus ring, clear of the caret and neighbouring glyphs by hit test; selection placement is unchanged. (3) Chiri has a separate 44 × 44px hit area without changing the masthead's look or stealing the title or Theme's hit area. (4) Theme closes on focus exit, including to browser controls at 360 and 1280px, and keeps the choice. (5) Before/after captures in six looks at both widths show no other difference; existing placement and theme tests stay intact. (6) Real keys and pointer or touch. (7) SPEC and design.md agree; journey walk and drift check pass. (8) Gate and secret scan pass, with before/after counts and no tests removed, skipped or loosened.
- Guardrails: owns the cue and masthead hit CSS, the narrow-window empty-line branch of `suggestion/controls.tsx`, Theme closing in `menu.tsx`, the named tests and docs, and this entry. No change to selection placement, the suggestion bar or flow, leave or conflict copy, co-editing, storage, dependencies, icons, fonts or paid APIs.

### PRD-R2 · The last documentation pass: what the repository says is what it does

- Status: Done
- Area: Product · Council: experience, skeptic (two passes) · From VAL-ENG-4's findings 2 to 4, 6 and 7, VAL-REV-2's M1, S1, S3 and N5, PRD-4's finding 3, and the hand-offs of DSN-P4, ENG-6b1, ENG-H9 and ENG-H10
- Acceptance: the README says what card 3 ships and lacks (an address per document in this browser, Back and Forward that ask, Stay that keeps the tab's history, New document only on an address that opens no document, no list yet) with journey stage 12 and one trade-off clause; its Markdown limits say what the editor does with reference-style links, unused definitions, footnotes, named entities and a code span's edge spaces, probed on main in Node and the browser, and the rare reload shapes get their own bullet; memory mode lasts until a reload or the tab closes. Risks 1 and 2 carry today's counts, and risk 3 and `ai-sessions/README.md` say the private list masks the account's email and connected services; the archive notes say the guide credits commits by subject, and the submission gate counts the email and the labels in the masked folder. SPEC §§3.3, 3.5 to 3.8, 4.3 and 8 match the code, and §3.9 the owner's open choice of a documents surface; ENG-6b1's hand-off carries ENG-H10's order for `open(to)`. The history line and the OpenRouter result stay as they were; the README stays within about five per cent of its length, every link resolves, gate and secret scan pass.
- Guardrails: README.md, SPEC.md, KANBAN.md and `ai-sessions/README.md` only; no source, test, script or journey change; nothing private quoted.

### OPS-1 · Run the production app in Docker

- Status: Done
- Area: Ops · Council: engineer, skeptic (two passes) · From the owner's 2026-12-02 request to containerize the app
- Definition: package the one Next.js app, editor and suggestion route together. Documents still live in the browser; there is no database service.
- Acceptance: (1) multi-stage Dockerfile pinned to an exact Node 24 tag, `npm ci` and build in one stage, lean non-root runtime on port 3000 by default (`PORT` can override it); (2) name-only context check proves env files other than `.env.example`, dependencies, build and test output, session archives and `.git` are excluded; (3) no key in the image, runtime provider configuration only, no configuration needed for demo; (4) one Compose service, demo on localhost:3000 and optional `.env.local`; (5) demo smoke shows editor 200, schema-valid suggestion 200 and document address 200, with commands, output and image size recorded; add an npm smoke script only if cheap, outside the gate; (6) `npm run dev`, `npm run build && npm start` and the gate work without Docker; (7) Docker build, demo, key and port instructions in README, Docker noted in SPEC; (8) gate and secret scan pass.
- Guardrails: Dockerfile, `.dockerignore`, `compose.yaml`, the image setting in `next.config.ts`, scripts in `package.json`, README's Docker section, SPEC's run lines and this entry only. No new dependency, source or test changes, or real keys in a container. Leave the shared Docker engine alone and remove test containers.

### AI-F1 · How the co-author produces an edit

- Status: Done
- Area: AI · Council: engineer, skeptic (two passes)
- Definition: judge the tracked edit and its reason for Improve, Shorten, Fix tone, a typed request and a refinement, across a selection, cursor block, heading, list item and several blocks. Fix demonstrated failures, not the model by preference.
- Acceptance: (1) report pass/fail and a note per fixture before and after; compare the lead’s new live sample with the archived Opus low nine, including tokens, cost and mean latency. (2) Keep all nine passing and cover missing promises: facts and Markdown, scope, latest draft, one-line reason, honest no-change/refusal and document instructions as data. (3) Free `npm run eval` and unit tests pass. (4) Retain the live results in `docs/eval/`; README, live checks and SPEC §5 match. (5) Gate and secret scan pass, with before/after counts and no removed, skipped or loosened test.
- Guardrails: suggestion adapters, AI-only HTTP handler fixes, eval script, AI fixtures and suggestion tests, evaluation docs, SPEC §5 and README’s AI lines. Owner update: use Haiku 5.5 with the writer’s Anthropic key, align `.env.example` and the configuration rows, preserve Opus as an override, and remeasure the shorter refinement on Haiku. Keep low effort. No changes to ports, UI or the starter passage. Only the lead runs the paid sample; no keys or raw diagnostics in proof. Shared done and evaluation sequence above.

### ENG-S3 · Plain keys do not erase a passage with a suggestion open

- Status: Done
- Area: Tech · Council: engineer, experience (two passes) · From the owner's 2026-12-02 report
- Definition: keep the keyboard with the suggestion bar after Send, through Working and into Refine, unless the writer deliberately goes back to the manuscript or another control.
- Acceptance: (1) with a selection and Ask AI or Ctrl/⌘ K, or a caret and Ctrl/⌘ K, send a typed instruction with Enter or click a quick action. Plain Enter while working or after arrival, including held across the reply, leaves the draft unchanged, pending and ready to accept. (2) Type “shorter” and Enter after arrival without clicking; nothing goes into the text. (3) No plain key can replace the inherited Ask selection; a selection made by the writer still works. (4) Typing elsewhere keeps the quiet reply and typing in the passage makes it stale. (5) Fresh Ctrl/⌘ Enter, Esc, Tab and Shift+Tab, held-key protections, polite arrival and visible focus still work. (6) Browser tests use real keys with no refocusing after a state change, including Backspace on arrival. (7) SPEC §§3.3, 3.6 and the journey match the walk and pass its drift check. (8) Gate and secret scan pass with before/after counts.
- Guardrails: suggestion focus and selection in `flow.ts`, `controls.tsx` and `keys.ts` if needed, their browser tests, the named SPEC and journey lines and this entry only. Leave providers and prompts, storage and the documents slip, Docker, accept/save order (ENG-S2) and the empty-line path (ENG-K1) alone. No dependency or paid request; remove or skip no tests.

### ENG-S2 · Accept waits for its save

- Status: Done
- Area: Tech · Council: engineer, skeptic (two passes)
- Definition: confirm the replacement's guarded write before changing the manuscript or closing its proposal.
- Acceptance: (1) A clean, older tab's refused Accept leaves its text, pending proposal and the other writer's stored revision intact, with the existing conflict notice. (2) Typing and dismissal during the write survive success or refusal. (3) Full, unavailable and unreachable storage leave the draft and proposal in place. (4) Browser and shared storage use the same use case; change the port only if necessary and cover every adapter in the contract. (5) A successful Accept keeps its undo step, announcements and focus. (6) Cover use-case interleavings, real tabs with a held lock, and isolated browsers on Compose; no regression test is removed, skipped or loosened. (7) SPEC §§3.3, 4.2 and the saving journey describe write before view. (8) Gate and secret scan with before/after counts; real PostgreSQL and shared browser suites pass.
- Guardrails: only the accept/save path, document use cases, necessary repository changes, their tests, the saving journey and its walk, the two SPEC sections and this entry. No provider, prompt, look, focus-after-asking or empty-line changes, dependency or gate changes. Shared definition of done and evaluation sequence above.

### ENG-K1 · Ctrl/⌘ K writes on an empty line

- Status: Done
- Area: Tech · Council: engineer, experience, skeptic (two passes)
- Definition: with the caret on an empty paragraph, ask for an idea and propose new Markdown on that line. The writer still owns the decision.
- Acceptance: (1) A blank paragraph anywhere opens an idea field without edit quick actions; Esc restores the caret. State how list items and headings behave. (2) The request names only the line, marks it while working and can be cancelled. (3) Show inserted blocks and their reason in every theme; nothing saved until Accept, one undo, Reject, Refine, stale and gone as for edits. (4) Hard-check both neighbours; permit multiple paragraphs, lists, headings and fences within the passage/document budget, or no change/refusal. Document instructions stay data. (5) Validate the empty target in the domain; keep ports and architectural boundaries. (6) Both providers use one contextual, same-language writing prompt. Preserve edit snapshots apart from the one approved sentence keeping prompt terms out of all reasons. (7) The deterministic demo labels its idea-based placeholder and why it exists. (8) Add paragraph/list/code eval cases, check their subject, shape, outside scope and plain reasons; record the free mock and lead-run Haiku evidence in `docs/eval/`, live checks and README. (9) Document the idea copy and remaining no-target notice. (10) Update SPEC, README, journey and its executable walk; keep the starter example. (11) Gate and secret scan pass with no lost tests.
- Guardrails: empty-line flow, controls, decorations and copy; request/domain, shared prompt, demo and eval; tests and named docs. Approved exceptions: shared application output limit/no-change with usage preserved, the client’s returned-target check and carrying the actual submitted target on Retry in `src/domain/session.ts`. No dependency, provider API, storage, masthead, focus-after-asking or accept-save-order change. Only the lead runs paid samples.

### ENG-H13 · Keep Show change and the leave question within reach

- Status: Done
- Area: Tech · Council: experience, engineer (two passes) · From VAL-UX1 findings 4 and 5 and the conflict wording note
- Definition: keep a quiet proposal reachable, give the leave question the keyboard until answered, and distinguish an out-of-date clean copy from unsaved text.
- Acceptance: (1) a single named **Show change** stays visible without a caret or page jump when a quiet change arrives above or below; pointer and keyboard reveal it and the button goes after the change has been in view, at 1280 × 800 and 360 px. A click during a wheel glide waits briefly for scroll to settle, with a deadline if no end is reported; a click on a still page reveals at once. (2) From the question's initially focused **Stay**, Ctrl/⌘ K, Enter and O chords do nothing; Tab and Shift+Tab cycle through the answers, Esc and the first plain Enter or Space choose Stay. Both answers keep their existing focus return; only explicit Leave discards. (3) In browser and shared storage, a clean conflict says a newer version was saved and how to see it; an unsaved draft keeps the stronger warning. (4) ENG-S2 and ENG-S3 behaviors still pass. (5) Use real pointer and keys, without refocusing between a state change and its key. (6) Update SPEC §§3.3, 3.6 and 3.7 and the journey and walk; drift check passes. (7) Gate and secret scan pass with before/after counts and no lost or loosened tests; shared browser suite passes on an isolated Compose stack.
- Guardrails: Show change placement and focus, leave-question keys, conflict copy and its presentation-only selection, their tests and the named docs only. No save/Accept order, co-editing, empty-line cue, phone Ask or masthead work, Theme, prompt, provider or dependency change. Only the exact clean-copy expectations in the two refused-Accept tests change; all their behavioral checks stay.

### ENG-H14 · A peer update keeps the writer's caret

- Status: Done
- Area: Tech · Council: engineer, skeptic (two passes)
- Definition: distinguish a late selection read from a lost move; preserve the writer's native text selection when a peer edit or caret redraw arrives before the editor has adopted it.
- Acceptance: (1) reproduce the original failure and trace the key, native selection, editor selection and transaction origin. (2) Hand off a pending selection before the peer update; settled selections still use Yjs's relative positions. (3) Force the ordering and prove the next key lands there in both copies; separately click another paragraph and type immediately while the peer types. (4) Keep the original concurrent real keys, both caret assertions and exactly-once convergence. Pin the editor library's 200 ms focus-reset behaviour separately; advance the test clock, not wall time. (5) Original test: 100/100 with two workers. (6) No other behaviour changes or lost, skipped or loosened tests. (7) Document the caret rule and the focus limit in SPEC §9. (8) Full loaded-host gate and secret scan pass with before/after counts.
- Guardrails: collaboration binding, its tests, SPEC §9 and this entry only. Use public APIs; no library patch, timer, retry or change to focus recovery, presence data, relay, save, join, suggestion or document format.

---

## Card 3 — Multiple documents (shipped)

- **Depends on:** the submission gate in the plan; the owner started the card before the gate ran.
- **Estimate:** 5 h 00, rough; re-estimate at the start.
- **Acceptance check:** a writer creates two documents, sees both listed, and opens either. A suggestion made in one can never be applied in the other. The repository contract suite passes for every shipped adapter, including PostgreSQL through a connection string.

| ID | Ticket | Area | Depends on | Est. | Status | Acceptance check |
|---|---|---|---|---|---|---|
| PRD-3 | Multi-document flows | Product | Gate | 20 m | Done in ENG-6a and ENG-6b1 | Create, list and open rules, including what happens to a pending suggestion on switching |
| DSN-3 | Document list and switcher | Design | PRD-3 | 30 m | Done in ENG-6c | List, empty and current-document states specified, styled and keyboard reachable |
| ENG-6 | Repository contract for many documents, routing by ID | Tech | PRD-3 | 90 m | Done in ENG-6a, ENG-6b1 and ENG-6c | Create, list and open work on the local or in-memory repository; the contract suite passes for every shipped adapter |
| ENG-7 | Shared PostgreSQL documents over HTTP | Tech | ENG-6 | 180 m | Done | The same repository contract passes on HTTP and real PostgreSQL; two profiles can open a Compose document and an older save cannot overwrite it |
| QA-4 | Cross-document safety e2e | QA | ENG-6 | 40 m | Done in ENG-6b1 | A suggestion pending in document A cannot be applied in document B, and still applies in A only while its passage in A is unchanged |

### ENG-6a · Many documents: repository contract and use cases

- Status: Done
- Area: Tech · Council: engineer, skeptic (two passes) · First half of ENG-6; the route and the document menu follow
- Acceptance: `DocumentRepository.list()` gives each stored document's id, title (domain rule: the text of the heading that opens it) and save time from `Clock`, newest first. Use cases create (empty or from given Markdown), list and open by id (a missing id is `DocumentNotFound`). The shared contract gains the listing cases for both adapters. A browser holding main's document lists it with the same id, revision and text. Use-case tests prove `DocumentMismatch` across documents. `openDocumentLibrary` in `src/composition/browser.ts` falls back to memory when the browser cannot store. Gate and secret scan pass with no lost tests.
- Guardrails: nothing visible, no route, no server storage and no new dependency. Storage keys in use stay the same and there is no index. Every create and save writes its save time into the record; a record written before this ticket lists without one until it is saved again.
- Hand-off: open `/d/<id>` with `openDocument` (a missing id is `DocumentNotFound`), never `loadOrCreateDocument`, which creates a new document instead, and give that editor the tab draft and exit save that only the pointer path has today. In memory mode the library's layer is a separate memory from the page's session; a full store stays on storage (`unavailable` is false) but refuses new documents with `RepositoryError`. A null `savedAt` needs wording in the menu. Once ENG-S1 lands, fold `loadOrCreateDocument` onto `createDocument`. ENG-7 must take save times from Effect's `Clock`, not the database's clock.

### ENG-6b1 · Documents by address: the rules every card 3 direction shares

- Status: Done
- Area: Tech · Council: engineer, experience, skeptic (two passes) · The route half of ENG-6; the documents surface waits for the owner's pick on DSN-X1's board
- Acceptance: (1) `/d/<documentId>` opens through `openDocument`, never `loadOrCreateDocument`, and the tab reads the header's name, then Chiri. (2) `/` opens the document this browser had open last, at its own address, and a first visit creates the starter; existing browser tests that open `/` pass. (3) An address with no document shows a sheet that says so, that documents are kept in the browser that wrote them, and New document; nothing is created without it. (4) At an address the tab draft, the exit save, the write barrier and the tab-conflict rule are the pointer path's; the page chooses storage or memory once, shared with the library; `loadOrCreateDocument` creates through `createDocument`. (5) Back, Forward and the wordmark wait for a save in flight; when saving has failed each asks first in one header row (Stay, Esc; Leave without saving), Esc reaching it before a pending suggestion, and leaving anyway is announced. (6) Leaving closes a pending suggestion and says so; a suggestion for A never applies in B, and A's applies while its passage is unchanged, in one tab and in two. (7) Within a tab, a document reopens with its caret and scroll; undo starts fresh. (8) Journey stage 12 and its walk. (9) Gate, secret scan and five green browser runs, with counts before and after.
- Guardrails: no documents surface, `Ctrl/⌘ O`, list or title line; no server storage or co-editing. The suggestion bar and its keys (ENG-H7), the Markdown modules (ENG-H8) and the design pass's style sheets (DSN-T1) are untouched but for a few rules from existing tokens for the guard row, the missing sheet and the wordmark link. Switching documents uses the native History API, so the page decides when a document has been left.
- Hand-off: every way to another document must go through the shell's `move` and the document's `leave` in `editor-surface.tsx`, so it waits for a save in flight and asks when saving has failed; a documents surface or `Ctrl/⌘ O` should take a Link's `onNavigate` interception as the wordmark does, never a plain Link or `router.push`, and the shell should then expose one `open(to)`, built in `home()`'s order (leave, then move) and not `create`'s, which pushes the address first, so a Stay would leave the declined document as a Forward entry (ENG-H10). The generic open-failure branch registers no leave, so text typed there leaves without a question; it cannot be reached with browser storage. ENG-7: a server adapter must not report a network failure as `DocumentNotFound`, and the sheet's reading of `RepositoryError` as a refused browser store (a `shortcut:` note) and `missing.why` must change with it. `readableAt`, `lastOpened` and `strandedDraft` in `src/composition/browser.ts` know the local-storage keys; fold them into `lastReadable(storage, getTab, id?)` in the adapter. On a full store, a document New document keeps in memory is not in the library's layer, so a list leaves it out. Outside this ticket's paths: for PRD-R1, SPEC §3.6 has no row for Esc on the guard row (Stay), and §4.3 says `loadOrCreateDocument` needs only `DocumentRepository` (it also needs `SecureRandom`); for the documents surface, Control/⌘ K is swallowed on the sheet by ENG-H7's key handler.

### ENG-6c · Card 3 direction A: the title menu

- Status: Done
- Area: Tech, with its design · Method: taste skill, audit first; ponytail · Council: engineer, experience, skeptic (two passes) · Built ahead of the owner's pick on DSN-X1's board: it lands if the owner picks direction A, and otherwise waits for the owner's word
- Owns: `src/adapters/inbound/editor/documents/`, the masthead in `editor-surface.tsx` and its module, the new keys of `copy.ts` and their SPEC §3.7 rows, `opening` in the port and both document adapters, `tests/contract/document-repository.ts`, SPEC §8, journey stage 13 and its walk, README's card 3 lines, design.md for the slip and this entry.
- Acceptance: (1) the document's name in the masthead opens the slip of DSN-X1 §15 beside the Theme menu at 1280 and 360px: one field, the open document named and not offered, the others with the one the writer came from first and then newest first, New document last, or New document “a typed name”; every way to another document goes through the shell's `move` and the document's `leave`. (2) Ctrl/⌘ O opens and closes it, checked in headed Chrome; arrows move the mark, Enter opens, Esc closes and gives the caret back; Esc reaches the question about leaving, then the slip, then a pending suggestion. (3) `DocumentSummary.opening`, the bounded first words derived like the title, in the port, both adapters and the shared contract; an untitled document lists as Untitled document then its own first words, and the field finds names, or an untitled document's first words, case and accents aside. (4) Leaving closes a pending suggestion, and the slip says so before the writer chooses; one blank sheet; an empty document opens on its title line, a proposal the owner may decline. (5) First run, empty library, loading after 150 ms, cannot read, no match, a long title, twenty documents and a tap on a phone, captured in six looks at 1280 and 360px, with contrast measured, a keyboard walk and the screen-reader names. (6) Journey stage 13 and its walk; README's card 3 sentence and trade-off clause. (7) Gate, secret scan, three browser runs in a row, counts before and after.
- Guardrails: no dependency, icon library or web font; the suggestion flow and bar, the Markdown modules and the session scripts untouched. Outside the owned paths, each with its reason in the report: `documentOpening` beside `documentTitle` in `src/domain/title.ts`; `listDocuments` and a `createDocument` that takes Markdown, passed to the shell by `src/composition/browser.ts`; in `editor-surface.tsx` beyond the masthead, the shell's `open(to)` and `create(markdown)` with their refs, and in `connect()` the title line and the caret of a document made by name; the title-line rules for `.writing` in `editor-surface.module.css` and their sentence in design.md; the exact list assertions of `tests/adapters/editor/persistence.test.ts` and `tests/application/document-library.test.ts` gain the new field; SPEC §§3.6, 3.9 and 4.4 and the sentence after the §3.7 table; README risk 2's figures.
- Deviation from DSN-X1 §15.4: while the list is on its way, past 150 ms too, nothing is marked and the arrows and Enter wait, so Ctrl/⌘ O and a quick Enter never start a document in place of switching back; §15.4 marked New document while loading. The phone's dock is not `aria-modal`: a screen reader keeps the expanded title, which closes it.
- Hand-off: (ENG-7) a server `list()` must derive `opening` from the start of each document's Markdown (`documentOpening` reads at most 1,000 characters after the title line), or store it beside the title; the slip's unreadable line reuses "Can't read documents in this browser.", which, like `missing.why`, speaks of browser storage; with a slower list the slip shows its loading rows and marks nothing until the list is in; New document's search for the blank sheet treats a failed list as no blank sheet, so it makes another. (Card 3) New document finds the blank sheet by listing first, so two tabs asking at once can land on the same blank sheet and meet the tab-conflict rule once both type; on a full store a document New document keeps in memory is still not in the list the slip reads (ENG-6b1's note), and each New document there makes another; with this browser's storage blocked, an address says it cannot read documents while the slip, listing this page's memory, says "No documents yet."; Shift Tab from the writing leaves the page (the sheet comes first), so without the shortcut the control is two Tabs away, after the wordmark. (Owner) the title line is a proposal: a single paragraph pasted onto it becomes the title, as a heading keeps its kind under a paste, and so does the first of several paragraphs pasted from a web page, while several plain-text or Markdown blocks replace it; declining it is one line in `connect()`, two CSS rules, J13.2's sentence and its assertions, and keeping it could make a paste onto the empty line land as body text.

### ENG-7 · Shared PostgreSQL document storage

- Status: Done
- Definition: share saved documents between browsers on the same trusted server, not live co-editing. Keep `DocumentRepository` as the only storage port. `DATABASE_URL` selects PostgreSQL on the server; the browser learns the mode from the page and selects HTTP or the unchanged browser store.
- Acceptance: (1) the shared contract passes on real PostgreSQL through `DATABASE_URL` and on HTTP through the real handler; summaries include `opening` and one guarded statement rejects stale writes. (2) Two isolated browsers can create/open, reload another writer's save and keep a losing draft. (3) With no database, dev, production and the gate keep browser storage. (4) Missing/read-refused copy matches the mode. (5) Compose starts a pinned healthy private database with a named volume and the server initializes its table. (6) Schema and size checks, validated UUIDs, bound queries and redacted failures. (7) One exact-version client. (8) README, SPEC §§3.7, 4 and 8 and journey limits match. (9) Gate and secret scan pass without a lost test.
- Guardrails: only the two composition roots select adapters, only the PostgreSQL adapter contains SQL; no suggestion, Markdown or visual changes. Check `npm run test:postgres` and `npm run e2e:shared` separately from the setup-free gate. No auth, data migration or merge of simultaneous edits.

## Card 4 — Real-time co-editing (shipped)

- **Depends on:** card 3's document route and menu, which have shipped. Keep ENG-S1's stale rule and ENG-S2's write-before-view rule, both on main.
- **Estimate:** 10 h 50 of agent effort after the ENG-8 decision, including PRD-4 and ENG-10.
- **Acceptance check:** the two-browser test of SPEC §9.4 passes: neither writer's edits in the test are silently lost, and a pending suggestion is blocked by the other writer's edit to its passage until regenerated, and left pending by an edit elsewhere.
- **Order:** PRD-4 from the start. ENG-9a first, then ENG-9b and ENG-9c together (ENG-9c builds against the fake and connects the real transport when ENG-9b is ready). Then AI-4, DSN-4 and ENG-10 together, then QA-5. ENG-9c owns the editor shell before DSN-4's presentation pass; AI-4 alone edits the suggestion code. DSN-4 adds the copy list to the journey before ENG-10 updates its shared-storage limits.
- **Shared storage:** ENG-7 shipped PostgreSQL, so ENG-10 was required. ENG-10 keeps the history beside the text in PostgreSQL, and co-editing works in shared-storage mode too (SPEC §9.1).

### PRD-4 · Co-editing scope and wording

- Status: Done
- Area: Product · Council: experience, skeptic (two passes) · Estimate: 30 m
- Owns: SPEC §§2.4, 3.7, 3.9 and 9, and the card 4 rows and entries here.
- Definition: record how a second writer joins, what each writer sees and what is out of scope.
- Acceptance: (1) Record the owner's four answers and merge ENG-8 appendix G into SPEC §9; offline editing is in scope. (2) Name the five presence and connection states, their `copy.ts` keys and the fixed writer names and colours in SPEC §§3.7 and 3.9. (3) Split ENG-9, update the downstream tickets and order, require ENG-10 with its current paths and explain what shared-storage writers see until then. (4) Leave the README as shipped today; QA-5 writes the co-editing section and limits. (5) Gate, including the journey drift check, and secret scan pass.
- Guardrails: documentation only; no source, test or README changes.

### ENG-8 · Decide the sync approach before any code

- Status: Done
- Area: Tech · Estimate: 60 m
- Definition and acceptance: compare library routes, prove convergence, settle transport, hosting, storage and revision mapping, and name the rejected options. The decision record is summarized in SPEC §9; the spike is not shipped code.

### ENG-9a · Co-editing transport contract

- Status: Done
- Area: Tech · Depends on: ENG-8 · Estimate: 50 m
- Definition: the opaque-byte port, domain types and in-memory transport from ENG-8 §6 and appendix E. No running app behaviour changes.
- Owns: `src/domain/collaboration.ts`, `src/application/ports/collaboration-transport.ts`, `src/adapters/outbound/collaboration/in-memory.ts`, `tests/contract/collaboration-transport.ts`, `tests/adapters/collaboration-in-memory.test.ts`, the five exact Yjs dependencies in `package.json` and `package-lock.json`, and this entry.
- Acceptance: (1) Effect-only inner layers and no sync-library use in the port; (2) a reusable suite proves join, start and same-lineage merge, refusal of a different lineage, update/presence fan-out, leave, forget/rejoin and reordered delivery; (3) four Yjs tests prove late/reversed/repeated delivery, refusal of a separately started copy, recovery after forget and two starts of one history; (4) the exact dependency pins and unchanged architecture checks; (5) gate and secret scan pass without dropped tests.
- Exact pins (ENG-8 §3.1): `@tiptap/extension-collaboration` and `@tiptap/extension-collaboration-caret` 3.35.1, `@tiptap/y-tiptap` 3.3.1, `yjs` 13.6.33 and `y-protocols` 1.0.7.
- Guardrails: no relay or SSE, editor/storage wiring, suggestions or SPEC changes. ENG-9b runs the shared suite against the real transport.

### ENG-9b · Relay and event-stream transport

- Status: Done
- Area: Tech · Depends on: ENG-9a · Estimate: 90 m
- Owns: `src/adapters/inbound/http/collaboration.ts`, `src/adapters/outbound/collaboration/sse.ts`, `src/app/api/collaboration/[documentId]/route.ts`, one line each in `src/composition/server.ts` and `next.config.ts`, and the relay and transport tests.
- Acceptance: the same contract passes on the network adapter against the handler. Bound the body and decode messages with a Schema. Cap retained rooms; test that reaching the cap leaves active rooms working. Test all six points of ENG-8 §4.4: `next start` exits within one second with a stream open; one Yjs instance runs on the server; room state survives dev module reload; updates are batched and a final send is tried when the page hides; hidden tabs give up or share the stream so the front tab can still sync and get a suggestion (eight-tab browser proof in ENG-9c); DSN-8 narrowed this: a hidden page keeps its stream while its browser holds at most four (SPEC §9.2); a second start of the same history merges. The adapter reconnects with a backoff when the stream gives up.

### ENG-9c · Editor sync and browser storage

- Status: Done
- Area: Tech · Depends on: PRD-4, ENG-9a and card 3's document route and menu · Estimate: 180 m
- Owns: `src/adapters/inbound/editor/collaboration/**`, `src/adapters/inbound/editor/editor-surface.tsx`, `src/adapters/inbound/editor/markdown/extensions.ts`, `src/adapters/outbound/document/local-storage.ts`, `src/application/documents.ts` and `src/composition/browser.ts`. Owns the affected tab and address tests in `e2e/save-states.spec.ts`, `e2e/documents.spec.ts` and `e2e/document-menu.spec.ts`, the eight-tab browser proof, and the affected steps in `docs/user-journey.md` and `e2e/user-journey.spec.ts` together.
- Acceptance: on the fake transport, prove the join rule (ENG-8 §5.3). A valid guest link with no copy waits read-only and creates nothing. A malformed address, a read failure and a missing document in shared-storage mode keep their own notices. Opening older Markdown with a newer sync record loses nothing. Back up an unreadable record; reopen a separately started editor on the shared copy only if the backup succeeds. Test the backup failure with local text still copyable. Prove that same-history tab saves merge, including the exit save, and that Accept can save on top of unsaved text. Rewrite the two tab-conflict cases from ENG-8 §7.3 for the new rule; keep the rest of the suite green and retain conflict coverage when merging is impossible. Assign distinct names as in SPEC §3.9 and expose connection state with `data-collab`.
- Handoff: once ENG-9b's transport is ready, select it in `src/composition/browser.ts` for browser mode. With the real transport and the fake suggestion provider, open eight app tabs in one browser. Check that the front tab syncs and gets a suggestion.
- Guardrails: no replay of saved Markdown over sync data and no sync field on the domain `Document`. Keep ENG-S2's save guard when merging or retrying and keep the existing typing, Accept and Undo checks green. AI-4 owns how suggestions follow remote edits; DSN-4 owns copy and presentation. Do not enable co-editing with shared storage.

### DSN-4 · Presence and connection states

- Status: Done
- Area: Design · Depends on: PRD-4, ENG-9c · Estimate: 60 m
- Owns: `src/design/**`, `src/adapters/inbound/editor/copy.ts` and presentation-only edits in `src/adapters/inbound/editor/**`, outside `suggestion/`. Add the new copy to the copy list in `docs/user-journey.md`.
- Acceptance: style the five states in SPEC §§3.7 and 3.9 from tokens in light and dark, and meet the contrast floors in every theme. Keep save and connection separate. Show names as well as colours. The remote caret and its label stay out of assistive technology, selection and copy. The journey copy check stays green.

### DSN-5 · See and find the other writer, with a name you can set

- Status: Done
- Area: Design · Depends on: DSN-4, ENG-H14 · Shared-storage enablement: ENG-10
- Definition: replace the margin name with one small flag at the other writer's caret. The existing folio opens a writers list and this browser's name preference. No accounts, permanent toolbar or second label.
- Acceptance: (1) full flag attached at both widths in System light/dark, Paper, Slate, Newsprint and Lamplight; state its temporary/pointing rule, with no blink or motion; (2) selection stays readable over proof; (3) coloured, printed names in the same bounded masthead and accessible summary; (4) pointer and keyboard go to the peer without taking the local insertion point, with an unavailable action if no caret; (5) automatic names by default, browser-only override and empty reset, colour still automatic; (6) plain, trimmed, control-stripped, length-limited names, including markup-like, long, empty and equal names; (7) six measured inks and a legible seventh, proof with three browsers; (8) no peer marks in selection, copied text or the accessibility tree; announce arrivals, named departures and renames once, politely; (9) one presentation wherever a live binding exists; (10) all three ENG-H14 tests unchanged and no extra peer-caret redraws over ten keystrokes; (11) isolated-context flag, folio and name-field captures in all six looks at 1280 and 360px; real-key/pointer presence cases, each new one repeated 20 times alone; (12) SPEC §§3.7, 3.9 and 9, design.md, Stage 14 and walk agree; (13) loaded-host gate and secret scan pass, counts before and after.
- Owns: `src/design/**`, editor presence presentation, browser name preference, `collab.*` copy, presence and design tests, journey lines and this entry. Do not change sync handling, join/save logic, relay/protocol, provider controls, storage, suggestion flow, README or gate configuration. No new dependency. Council: experience and skeptic, two passes.

### AI-4 · Suggestions under remote edits

- Status: Done
- Area: AI · Depends on: ENG-S1, ENG-9c · Estimate: 90 m
- Owns: `src/adapters/inbound/editor/suggestion/**` and its tests.
- Acceptance: a remote edit to the passage blocks Accept; a remote edit elsewhere does not, and Accept works while the other writer types. Regenerate re-requests against current text; nothing is applied automatically. Test the six cases of ENG-8 §8.2 and the checks of appendix F for `changeMap`, computed once per transaction and used for decoration, focus and in-flight mapping. Deleting the passage closes the suggestion with its notice. Test the identical-neighbour case in appendix F: never let Accept act on a twin when the original was deleted. On the fake, Accept and Regenerate each finish within one second while the other writer keeps typing elsewhere. A half-typed Refine survives an edit to its passage. Keep ENG-S2's write-before-view rule: a refused Accept sends no replacement, and a late save reply does not reverse newer edits or dismissal. One undo reverses only the accepted change even when Accept follows typing.

### ENG-10 · Server storage keeps the sync record

- Status: Done
- Area: Tech · Depends on: ENG-7, ENG-9b, ENG-9c · Estimate: 60 m
- Owns (as the 3 December brief widened it): the PostgreSQL adapter and its schema, the HTTP repository and the document routes for the sync record, the repository port (`src/application/ports/document-repository.ts`) with every adapter and the shared contract suite, the shared-mode wiring in `src/composition/browser.ts` and in the editor's collaboration wiring, `tests/postgres`, `tests/shared`, and the shared-storage lines of SPEC §§4, 8 and 9. After DSN-4's copy edit, update the limits for shared storage in `docs/user-journey.md`; pair any changed step with `e2e/user-journey.spec.ts`.
- Acceptance: co-editing works with shared PostgreSQL storage. Store the sync record with the document under the same revision check and prove both are restored after a server restart. Use the real PostgreSQL contract at `tests/postgres/documents.integration.ts` and shared browser suite at `tests/shared/documents.browser.ts` for this proof, outside the database-free gate.
- Guardrails: no SQL outside the PostgreSQL adapter. Do not turn a server failure into a private copy or weaken the revision check.

### QA-5 · Two-browser acceptance

- Status: Done
- Area: QA · Depends on: ENG-9b, ENG-9c, AI-4, DSN-4, ENG-10 · Estimate: 90 m
- Owns: `e2e/co-editing.spec.ts` and its helpers, the README, and this board and card tables. Correct SPEC §9.4 only if a step is wrong.
- Acceptance: run the four steps of SPEC §9.4 in two isolated browser contexts on the fake provider, one with no copy. Compare canonical Markdown; every token remains exactly once, and a pending suggestion stays private. Show three consecutive green runs with the rest of the suite (original target: 90 seconds), one on the production build and twenty repetitions of the new file alone. Check restart recovery against `next start` outside the gate (ENG-8 §10.2) and verify the shared-storage proof from ENG-10. The README puts OpenRouter first and records the shipped modes and limits. A concurrent removal or kind change can lose words in that block; see SPEC §§9.1 and 9.3 for the other same-block limits.

## Main audit follow-ups — 3 December

### ENG-12 · Check the stored passage before Accept

- Status: Done
- Area: Tech
- Owns: Accept, suggestion size checks, their regression tests and the corresponding SPEC rules.
- Definition: prevent an old proposal from overwriting a passage the other writer already saved.
- Acceptance and outcome: both stores check the latest stored passage and serialized size on every Accept write attempt. A changed passage stays intact with Regenerate available.
- Landed: `e2d61f2`.

### ENG-13 · Save after an outage, recover backups and list memory-only notes

- Status: Done
- Area: Tech
- Owns: save recovery, draft backup notices, the memory-only library, and their tests and docs.
- Definition: finish a pending save after an outage, return displaced words to their writer, and keep memory-only notes findable.
- Acceptance and outcome: pending saves finish without another key, notices offer the prior draft, and memory-only notes stay searchable with a warning on exit. A closed tab’s rejected independent copy stays as a backup without a notice.
- Landed: `59bc03f`.

### ENG-14 · Preserve the caret and passage, and bound outgoing edits

- Status: Done
- Area: Tech
- Owns: selection on stored merges, passage mapping, outgoing edits and reconnect presence, and their tests and docs.
- Definition: keep writing and review in place as stored edits arrive, and avoid an edit queue or stale roster on a slow connection.
- Acceptance and outcome: stored merges preserve the caret; unique adjacent cuts keep Regenerate. Later edits batch behind one outstanding request, and rejoining clears departed writers.
- Landed: `2e8a0ff`.

### DSN-7 · Fix six interface defects found in the audit

- Status: Done
- Area: Design
- Owns: suggestion controls, invitation and menus, and their behavior checks and docs.
- Definition: make the caret and revealed change visible, preserve instructions, and make sharing and menu keys reliable.
- Acceptance and outcome: the caret and revealed change stay visible, no Ask or Refine words are lost, Copy link states the correct scope, and the first arrow works in Model and Theme. Both widths and both storage modes were checked.
- Landed: `bbd099a`.

### QA-6 · Close out the board and README

- Status: Done
- Area: QA · Depends on: ENG-12 to ENG-14, DSN-7
- Owns: this board row and these audit follow-up entries, `README.md`, one sentence in `ai-sessions/README.md`, and corrections to false statements in `SPEC.md`.
- Definition: make the submission docs describe the last product commit, the deferred audit work and the published archive.
- Acceptance: record the shipped fixes and count the tests and history at `bbd099a`; check co-editing limits; rehearse cloning without the archive; have a fresh reviewer check five numbers; pass the gate, secret scan and build.
- Guardrails: docs only, no archive collection or private list; one fresh review, no council.

## Owner follow-ups after the audit — 4 December

### DSN-8 · The writers here, always in the header

- Status: Done
- Area: Design
- Owns: the presence adapter files (`src/adapters/inbound/editor/collaboration/presence.tsx`, `writers.ts`, `binding.ts`, `room.ts`), `copy.ts`, `editor-surface.tsx` and its stylesheet; by the lead's decision on the presence lifetime, the stream rule in `src/adapters/outbound/collaboration/sse.ts`; their tests, journey stage 14, SPEC §§3.7, 3.9 and 9, `design.md` and one README limit.
- Definition: show who else is in the document all the time, as a mark each in their colour with their name, and a placeholder for a writer with no name, replacing a sentence that was also a button and read a colour word as a name.
- Acceptance and outcome: the header line under the Chiri mark holds this writer's own entry (“You as Mina”, with an invitation to add a name in place) and a pen and name for each other writer, a guest where none is set, then one “+N” opening the full list of up to 32 when the line is full. It was checked at 1280 and 360 px in all five themes, with one, two and three other writers, in browser and in shared storage, in one row with the header's height unchanged, with the contrast floors measured on the page. A name set in one browser reaches the other's header, caret flag, selection label, list and announcement without a reload. A writer stays shown while hidden or covered: the 30 s awareness timeout no longer removes a peer, a rejoining writer renews its presence (an idle writer used to stay unseen after any reconnect), and a hidden page keeps its stream while its browser holds at most four, giving it up by message when a later page needs the room. Limits: more than four Chiri pages in one browser, no Web Locks, and a dead network until the relay notices. Follow-up, not built: a relay-side presence lease (a heartbeat while hidden) would lift the first limit.
- Landed: the commit that carries this entry.

### AI-6 · Commands for Ask AI: “/” and the tone choices

- Status: Done
- Area: AI
- Owns: the command vocabulary and its reader (`src/domain/commands.ts`), the directives in `src/adapters/outbound/suggestion/prompt.ts`, the demo co-author's command rules (`fake.ts`), Ask AI's fields, quick actions and Tone menu and the manuscript's “/” (`suggestion/flow.ts`, `controls.tsx`, `commands.tsx`, `command-names.ts`, `suggestion.module.css`, `menu.tsx`, `copy.ts`, the phone field's padding in `editor-surface.module.css`), the eval runner's mock list and the command fixtures, their tests, journey stage 3 and J10.4, SPEC §§2.3, 3.3, 3.6 to 3.8, 4.2 and 5, `design.md` and two README sentences.
- Definition: let a writer give the co-author a command by name, as command shortcuts do in other tools: “/” on an empty line, on selected words, or at the start of Ask AI's field lists the commands that apply there; typing narrows them, Enter runs one, and the writer's own words can follow it. The quick actions become commands, and “Fix tone” gives way to four tone choices.
- Acceptance and outcome: thirteen commands (Improve, Shorten, Proofread, Expand; Formal, Friendly, Confident, Plain; Bullets, Translate; Continue, Summary and Outline on an empty line) are a closed vocabulary in the domain. The instruction stays what the writer typed, so retry, regenerate, refinement and the history carry it unchanged and the request contract is untouched; the prompt adds each named command's directive once, from the current instruction or an earlier turn, and never reads the document for commands. The slash is caught as typed text, never inserted: a second “/” types one slash where it was asked, Esc gives the next key back to the text, and a slash in prose, in code or over code is a slash as before. The list is a combobox in a menu's material that flips above a phone's dock. The six choices and Cancel do not fit one row at 1280 px, so the tones sit behind one Tone key. Demo mode runs Improve, Shorten and Formal and marks the other ten “Needs an API key” in the list and the Tone menu; a mock `npm run eval` names their ten cases instead of failing them. Checked at 1280 and 360 px in Paper and Slate, with two writers and in shared storage.
- Landed: the commit that carries this entry.

### DSN-9 · Five interface improvements from the final audit

- Status: Done
- Area: Design
- Owns: the failed bar's words and the group's name (`src/adapters/inbound/editor/suggestion/controls.tsx`), by the lead's decision the class on words that replace struck words (`decorations.ts`, `suggestion.module.css`), `copy.ts`, the demo's repeated-words reason in `src/adapters/outbound/suggestion/fake.ts`, the name field and caret flags (`collaboration/presence.tsx`, `writers.ts`), `src/design/base.css`, the starter's first lines; their tests, journey stages 1, 3, 5, 7 and 10, SPEC §§2.3, 3.3, 3.4, 3.7, 3.8 and 3.9, `design.md` and the README.
- Definition: take the five improvements the final interface audit at `2baad21` proposed and left open (its findings 4, 5, 8, 11 and 13), each by the smallest change it named.
- Acceptance and outcome: a refinement that brings no change while the earlier suggestion is drawn says “No further change. Your earlier suggestion is still here.”, and the control that returns to it reads **Back to suggestion** after any failed refinement; Accept, Reject and Refine work at once after it, by pointer and by keys, and a first request keeps “No change suggested.” The demo's repeated-words reason no longer asks the writer to name the occurrence. Ask AI's tooltip says “Suggest an edit to this passage, focused on your selection”, as SPEC §2.3 now states the scope. A 4px sliver of paper parts struck words from the words replacing them, measured at 360 and 1280 px in all five themes with the copied Markdown unchanged, and the review controls are the group “Suggestion”. By the lead's decision the bar stays inside the editor, so the document's accessible value still holds its words, a recorded limit. The starter's first lines lead with the selection route, Ctrl/⌘ K and “/”, and leave refinement and Undo to the moment they are used. The name field holds at most the 16 characters a name keeps, cut as it is typed or pasted, and carets at one spot share one flag with “+N”; flags a letter apart can still overlap.
- Landed: the commit that carries this entry.

### SEC-2 · Three fixes from the security check, and two limits stated

- Status: Done
- Area: Tech
- Owns: the relay's answer to HEAD (`src/adapters/inbound/http/collaboration.ts`), the response headers in `next.config.ts`, the revision rule in every document store (`postgres.ts`, `in-memory.ts`, `local-storage.ts`) and in the port's comments, the create rule at `POST /api/documents` (`src/adapters/inbound/http/documents.ts`), in PostgreSQL and in the browser's HTTP client (`http.ts`), their tests (the relay's unit tests, the shared repository contract, `tests/security-headers.test.ts`, `e2e/security.spec.ts` with an optional document id for `pair()` in `e2e/collaboration-helpers.ts`, `tests/adapters/http/documents.test.ts`, `tests/postgres/documents.integration.ts`, and two shared-storage cases), SPEC §§4.4, 4.6, 4.7, 8 and 9, and three README sentences.
- Definition: the check before the repository is made public (SEC-1, at `37f41d0`) reproduced three weaknesses, each a few lines to fix, and two limits the README did not state. The owner answered “yes both of those recomendations can be addressed”.
- Acceptance and outcome: a HEAD to the collaboration route, which Next answers with the GET handler and whose body it never reads or cancels, gets the stream's headers and joins no room. After 32 HEADs to one document a writer still joins and co-edits; after HEADs to 128 other documents a new document still joins. The other GET routes only read, so a HEAD there leaves nothing behind. Every page, asset, event stream and API response carries `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`, and none says `X-Powered-By`. A save that names any revision but the next is refused as a `RevisionConflict` by PostgreSQL, the in-memory store and browser storage alike, so no save can move a shared document to a revision the next save cannot follow; every caller that saves already named the next revision. By the lead's decision on the create rule, `POST /api/documents` and PostgreSQL create a document only at revision 0 and refuse any other as a `RevisionConflict` (409), so one crafted create can no longer leave a blank document that New document reuses and no save can follow. A browser's own stores still take a document at its own revision, as the page's memory fallback copies one it already holds; the shared contract creates its documents at 0 and saves them up. The README now says that deleted words stay readable on the server until it restarts, even in a document one writer has open; that anyone who can reach the server can use its AI key while plain `npm run dev` listens on every interface; and that a document an earlier version left at a revision no save can follow needs the database. Each reproduction is a test that fails on main. Not in this ticket: a Host check, a content security policy, rate or spend limits, and trimming the relay's merged history.
- Guardrails: nothing a writer can do changes; one fresh review, no council.
- Landed: the commit that carries this entry.

### AI-7 · A co-author worth asking: tones that differ, honest no-changes and a writing set that keeps them

- Status: Done
- Area: AI
- Owns: the words the model is given (`src/adapters/outbound/suggestion/prompt.ts`), the evaluation (`scripts/eval.ts`'s `--writing` suite; `tests/fixtures/ai/check-draft.ts` and `evaluate.ts`; the writing set in `tests/fixtures/ai/writing/`; four command fixtures; two recorded runs in `docs/eval/`), their tests and the prompt snapshot, SPEC §5, this entry, one README run, and at the owner's request three model-menu screenshots in `docs/` with the lines that show them: `model-menu.png` in the README, `model-menu-writer-green.png` and `model-menu-writer-blue.png` in `docs/live-checks.md`; the owner's own list “What I’d build with more time”, word for word, in the README's last section; EVAL-1's model comparison, unchanged (`docs/model-comparison.md`, `docs/eval/model-comparison/`), with one README line; and the README's links to the owner's two videos.
- Definition: test what the co-author gives back as a reviewer meets it (OpenRouter, GPT Luna, effort none), find where it reads like a gimmick, and change the words it is given until it reads like a collaborator; keep the writing set, and a check that needs no model for each fixed failure.
- Acceptance and outcome: a writing set of twelve passages (an e-mail, a README paragraph, release notes, an essay, meeting notes, Spanish, a heading, one list item, a typo, a passage already good, two empty lines) with what applies of the commands, four typed requests and two refinement chains, 174 requests per run, three samples before and after. The before-runs showed four tones that read alike (1 or 2 passages of 10 told them apart), Improve and “fix the grammar” rewording text that needed nothing, Expand and an outline repeating the rest of the document, reasons in French or Spanish under English notes, and refinements that dropped a list. The new words make a tone show in every sentence, Improve a light polish that may say no change, a grammar request touch only errors, nothing copied from the rest of the document, and a refinement keep the latest draft's form; on the nine passages measured in full the share of requests passing every check rose from 69% to 90% and honest no-changes from 59% to 100%, tones read differently on 6 or 7 passages of 10, the eval suite passed 30 and 29 of 30, and latency stayed at 1.2 s. New checks: no contractions in Formal, no five-word phrase repeated from the document or said twice, no exclamation mark from Friendly, and the tone comparison; corrected checks: the continuation's fact, lower-case facts and numbered-list markers. Not met: tones on 9 passages of 10 (the heading never, Plain on text already plain), Improve on the already-good note (1 of 3), and Formal turning a bulleted draft back into prose. The assessment's OpenRouter key expired on 4 December 2026 at about 16:33 UTC; every figure here was measured before then, and the other requests on three passages, the old prompt on the three other models and the editor walk were not measured.
- Landed: the commit that carries this entry.

---

ENG-H2b terminology note: “Apply” in ENG-5 and QA-1 refers to the **Accept** button; “Apply is disabled” means **Accept** is disabled.

AI-E1 command note: `npm run ai:check` in AI-1, AI-2, AI-3 and AI-Q1 is now `npm run eval`; `--live --contract` runs their sixteen contract fixtures.
