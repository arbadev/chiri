# Code Context — ENG-H2b #4, #23, #32, #34

**Use the existing `retry` event for rephrasing.** Extend its payload with an optional edited instruction; do not dismiss and reopen Ask. A failed regeneration can have history but no previous diff, so reopening would silently discard the history and could target the current caret instead.

## Files Retrieved

Paths below are relative to `/Users/and3/.treehouse/chiri-8e776d/4/chiri`.

1. `src/domain/session.ts:6–28,32–74` — legal events, bounded history and previous-diff restoration.
2. `src/adapters/inbound/editor/suggestion/flow.ts:25–32,48–87,88–132,144–170`; `src/adapters/inbound/editor/suggestion/session.ts:7–26` — mapped target, request body, save/abort guards and dispatch. `src/adapters/inbound/editor/suggestion/decorations.ts:147–175` maps the target through edits.
3. `src/adapters/inbound/editor/suggestion/controls.tsx:12–79`; `src/adapters/inbound/editor/editor-surface.tsx:179–193`; `src/adapters/inbound/editor/copy.ts:3–29` — keyboard routing, fields, messages, header and notice.
4. `src/composition/server.ts:8–21`; `src/app/page.tsx:7–11`; `src/composition/browser.ts:40–42` — the same allowlisted provider name feeds the server route and the header.
5. Validator: `/Users/and3/.firstmate-projects/8e776d9a503bd6e79c15f04a833fac9f38923fc13bc3990d8569e2592a32477b/data/chiri-val-fable/report.md:75–84,240–246,315–321,331–343`. Contract and test locations below.

## Key Code — #23

| Failed request | What `retry` must retain | Dismiss / cancel in-flight retry |
|---|---|---|
| Initial Ask | Original attempt, `history: []` | Idle |
| Refine | Prior history plus the last **successful** `{ instruction, replacement }`, capped at five; `previous` holds the diff. The failed instruction has no replacement to append. | Previous pending diff, **stale** if the document changed |
| Regenerate | The stale suggestion's history, unless the mapped target text changed. Regeneration does **not** set `previous`. | Idle, even when history is nonempty |

In `src/domain/session.ts:65–72`, keep the spread of `state.attempt`, the new request ID, history reset and `previous`. Replace only `instruction` when edited. In `src/adapters/inbound/editor/suggestion/controls.tsx:39–46,69–77`, prefill the failed field from `session.attempt.instruction`; route its trimmed, nonempty Enter submission to `retry`, **not** the current catch-all `refine`. Keep the 500-character bound, NoChange's polite status/rationale, and the other errors' alert. **Trap:** `request(action, instruction = "")` forwards `""` even for today's plain retry. Omit the override or fall back on empty; `event.instruction ?? old` alone would send a blank instruction for that path.

## Architecture and other findings

- **Target/history safety:** `src/adapters/inbound/editor/suggestion/flow.ts:108–131` flushes, checks session identity, resolves the *mapped overlay range*, and compares the prior submitted target text with the live slice. The actual POST uses `submitted.target`, not `attempt.target` or the caret (`:62–70`). Keep history for edits elsewhere, including offset shifts; clear it for changed target text; a deleted target or failed flush must not post. No new session state, server contract, generator, or persistence change is needed.
- **#32:** Disable only the prompt's submit button while its trimmed input is empty; leave quick actions usable. Mod-K when active should focus the bar's instruction input if applicable, otherwise its first enabled action (not disabled Accept); consume the shortcut without starting a request or changing targets. Keep Escape and the composing guard. For `InvalidRequest` / `GeneratorMisconfigured`, omit Try again; do not leave an implicit unchanged Enter retry. On idle Mod-K with no target, announce existing `error.invalidRequest` without posting; avoid saying a suggestion went stale when none existed. The existing “Try a smaller one” is wrong for empty text: propose **“Place the cursor in a paragraph with text, or select text to edit.”** under open decisions, not as a fourth new copy key. Preserve the existing save-conflict/unavailable guards (`src/adapters/inbound/editor/editor-surface.tsx:26–31,112–122`).
- **#4:** Trim/lower-case the configured name **before** the existing allowlist lookup in `src/composition/server.ts:11–20`. Only *unset* defaults to fake; blank, whitespace-only and unknown values stay unconfigured and must never be echoed. In `src/adapters/inbound/editor/editor-surface.tsx:180–185`, map fake → existing `demo.badge`, claude/openrouter/null → the three authorized labels **Claude / OpenRouter / Not set up**. A recognized live provider without a key is still that provider, not demo. Keep the long explanation only in the failure bar: `src/adapters/inbound/editor/copy.ts:22` already mentions provider name, key, model and credit. `scripts/ai-check.ts:27–34` separately uses exact matching; note any CLI consistency follow-up rather than expanding this UI fix or running it.
- **#34:** The button says **Accept**, including when disabled (`src/adapters/inbound/editor/suggestion/controls.tsx:59–67`). Correct `SPEC.md:74,130,558,569`; `SPEC.md:380` describes an operation, not a control, and `applySuggestion` is not a UI label. Bring `SPEC.md:116,127–139,170–175,197–206` into line with provider selection/labels, edited retry, nonretryable failures, active/no-target Mod-K, and stale restoration on failed-refine dismiss/cancel. `SPEC.md:453` already states the correct reset rule. Add a one-line amendment to historical ENG-5 / QA-1 criteria (`KANBAN.md:304–313,370–375`), following the existing ENG-5b amendment, rather than rewriting completed ticket history. `KANBAN.md:524` also uses Apply in a future ticket. No need to rename the domain operation or change unrelated validator items.

## Tests to preserve or add

- **Reducer:** extend `tests/domain/session.test.ts:22–46,59–82` with edited retries for all three rows above, fresh IDs and no duplicate turns; cover a failed regeneration with **nonempty** history and a failed refinement with `resetHistory: true` and stale `previous`. Plain retry and late-answer rejection stay green.
- **Browser:** `e2e/suggestion-flow.spec.ts:61–86,189–257` already checks prior draft, no-change, remapping and blind retry. Use `noop` or a refusal on the editable two-sentence fixture, move the caret, rephrase in the bar, assert the *outgoing* instruction, mapped target slice, revision, history and unchanged document. For a failed regenerate, fail that request once after an outside-target edit; for an inside-target edit expect `history: []`. Keep `e2e/engineering-hardening.spec.ts:68–106` (no resurrection of discarded text). The blanket `retry`-enabled assertion at `e2e/suggestion-flow.spec.ts:229–245` **must** distinguish misconfiguration; add no-retry coverage to `e2e/save-states.spec.ts:131–141` for InvalidRequest. `e2e/suggestion-flow.spec.ts:146–152` specifically asserts Tab → Retry; don't silently break it when adding Mod-K focus.
- **Keyboard/config/copy:** extend `e2e/editor-polish.spec.ts:17–39` for empty/whitespace Ask, quick actions, active Mod-K focus, and idle no-target notice/no POST. Add mixed-case/padded settings and all four display labels; retain blank/unknown/prototype-like rejection and no-network assertions in `tests/adapters/http/suggestions.test.ts:19–26,88–96` and `tests/adapters/http/provider-switch.test.ts:7–25`. `tests/adapters/editor/suggestion.test.ts:22–25` already checks approved copy against SPEC; include the three new rows.

## Start Here

`src/domain/session.ts:59–72` first: one amended `retry` branch serves failed Ask, refinement and regeneration without discarding the writer's context. Then wire the form in `src/adapters/inbound/editor/suggestion/controls.tsx:39–77` through the existing mapped request path.

Static scout only. No project files changed, tests or servers run, git operations performed, or environment files accessed. Runtime focus and mobile failed-bar fit remain unverified; the empty-target wording needs owner approval.
