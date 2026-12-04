# Code Context

**Smallest complete design:** make `focus` a request-only hint, captured once when Ask opens. Reuse that snapshot on every attempt in the same flow. `target` remains the canonical Markdown block range and `original` remains its exact slice; neither is the selected plain text. No success echo, saved field, extra port, or new session transition is necessary.

## Files Retrieved

Paths below are relative to `/Users/and3/.treehouse/chiri-8e776d/2/chiri`, inspected at `0814680`.

1. `src/adapters/inbound/editor/suggestion/flow.ts:25–42,62–94,108–142` — selection snapping, Ask, POST construction, mapped resubmission and Accept. `src/adapters/inbound/editor/markdown/blocks.ts:14–40` distinguishes editor positions from canonical Markdown offsets.
2. `src/domain/request.ts:6–26`, `src/domain/limits.ts:1–5`, `src/domain/errors.ts:3–7` — actual POST schema, target cap and safe invalid-field allowlist. `src/application/ports/suggestion-generator.ts:7–19`, `src/application/request-suggestion.ts:7–16` — port type and the explicit decode → slice → generate projection where focus would otherwise be lost.
3. `src/domain/session.ts:6–28,32–73`, `src/adapters/inbound/editor/suggestion/session.ts:5–26` — retry clones the attempt, refine/regenerate rebuild it, and a successful response discards it. `src/adapters/inbound/editor/suggestion/controls.tsx:18–42,59–76` — both Ask entry points and subsequent actions share the same connected flow.
4. `src/adapters/inbound/editor/suggestion/client.ts:6–9,19–37`, `src/adapters/inbound/http/handler.ts:14–32,35–56`, `src/adapters/inbound/http/contract.ts:5–19` — client serializes the complete request; handler uses the shared decoder even with a misconfigured provider. `src/domain/model.ts:22–39`, `src/domain/document.ts:5–9,15–23` govern returned suggestions and whole-block stale/apply checks; leave them alone.

## Key Code

- Add `focus: Schema.optionalKey(Schema.String.check(Schema.isBetweenLength(1, MAX_TARGET_LENGTH)))` to `SuggestionRequest` and `readonly focus?: string` to `GenerateRequest`. Reuse the 20,000 UTF-16-unit budget rather than inventing another knob. Omit an absent/empty selection, preserve selected bytes including surrounding spaces, reject—not clip—invalid wire values. Add `"focus"` to `InvalidRequest.fields.field`; otherwise a validation error falls back to `Invalid body.` instead of `Invalid focus.`. No need to change the 4 MiB reader or HTTP error/status mapping.
- In `requestSuggestion`, destructure `{ documentId, baseRevision, ...request }` from the **decoded** input; derive `original` as today and pass `{ ...request, original }` to `generate`. Continue explicitly returning the existing suggestion fields. This forwards a present focus and preserves absence under `exactOptionalPropertyTypes` (`tsconfig.json:7–9`). Do not require `original.includes(focus)`: visible `use maps` can span `**use** [maps](…)`.

## Architecture

- In real `ask()` after the idle/target guard, capture the actual editor selection’s plain text alongside `askedDoc`; replace the snapshot on **every** new Ask, including caret-only Ask. Read editor `from/to` before snapping; a caret or textless node selection has no focus. For multi-block text, preserve boundaries and hard breaks rather than joining words. Only attach `{ focus }` to the POST when present. This is per-editor selection metadata, not a second state machine.
- **Do not recapture from `live` or the current caret.** `flow.ts:118–130` calls `selectionTarget(editor, range)` on the *mapped whole-block overlay* every time; selection can already have moved into a control. The synthetic cancel/ask on a document edit while prompting (lines 121–124) must preserve the original Ask snapshot. Retain it for refine, stale regenerate, failed retry and restored previous drafts; `resetHistory` clears obsolete replacements only. A deleted target still dismisses. Adding `focus` only to domain `Attempt` would lose it on `received`; echoing it in `Suggestion` merely to recover client-owned data would expand the response contract.
- `src/adapters/outbound/suggestion/prompt.ts:3–16` must consume the new port field for real models: serialize the optional quote as document **data**, not an instruction. Request the entire replacement target, not just the quote. Both providers already pass the request to this builder (`src/adapters/outbound/suggestion/claude.ts:45–51`, `src/adapters/outbound/suggestion/openrouter.ts:75–79`). No provider SDK/config changes. Document the addition in `SPEC.md:303–310,345–366,404–409,449–455`; the block/stale guarantees in `KANBAN.md:304–313` stand.

### Test pitfalls

- `tests/domain/request.test.ts:10–35` and `tests/adapters/http/suggestions.test.ts:19–38,81–86`: retain a no-focus case, test exact/over-limit UTF-16 lengths, empty/null/wrong type, and exact non-echoing `400 Invalid focus.`. `tests/adapters/editor/suggestion.test.ts:172–175` can add `focus` to the existing rejected-field table.
- `tests/application/request-suggestion.test.ts:8–22`: use a recording generator (or inject one via the HTTP handler) and assert it receives the **plain quote plus unchanged whole-block original/target**. A fake success does not prove forwarding: `src/adapters/outbound/suggestion/fake.ts:48–52,158–165` can produce the same result without the field. `tests/adapters/suggestion/prompt.test.ts:6–22` already asserts the no-focus prompt shape; add a quoted/instruction-like focus case.
- `e2e/suggestion-flow.spec.ts:29–49,61–73,164–186,189–253` already intercepts request bodies. Use a deterministic text selection across inline formatting; check submit, refine, regenerate and retry all send its exact text after moving the caret. Assert target stays block-snapped; a fresh cursor-only Ask must omit the key. Cover a preceding edit while prompting (synthetic re-ask) and a changed target where history resets but focus survives (`e2e/engineering-hardening.spec.ts:68–105`). Inspect the raw POST: testing only session fixtures, or only a shared schema that strips unknown keys, can hide a missing field.

**API checks:** [Effect v4 schema](https://effect.website/docs/v4/schema/basic-usage) and [filters](https://effect.website/docs/v4/schema/filters), checked against Effect 4.1.7 `node_modules/effect/src/Schema.ts:2384–2409,8617–8622`; [ProseMirror `Node.textBetween`](https://prosemirror.net/docs/ref/#model.Node.textBetween), checked against `node_modules/prosemirror-model/src/node.ts:99–106` and `node_modules/prosemirror-model/src/fragment.ts:52–68` (1.25.13 via the pinned Tiptap stack, `package.json:20–27`). The PM method accepts optional block/leaf separators; without leaf handling an inline break can disappear.

## Start Here

Open `src/adapters/inbound/editor/suggestion/flow.ts:88–130` first: it shows the only genuine selection capture and the easy-to-confuse mapped retries. Then follow `src/application/request-suggestion.ts:7–16` to the generator.

Read-only scout; no implementation, tests, servers, environment reads or provider calls. Residual limit: a plain quote may repeat or disappear after an edit. It is guidance, not an address or authority to resurrect deleted text; only the current mapped block is replaceable.
