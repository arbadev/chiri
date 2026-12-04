# Code Context — ENG-H1, `fm/chiri-eng-h1` at `7fed06b`

## Files Retrieved

- `src/adapters/inbound/editor/suggestion/flow.ts:24–30,61–90,103–147` — target selection, request, result, edit and acceptance paths.
- `src/adapters/inbound/editor/editor-surface.tsx:74–129` — autosave, canonical snapshot, and commit boundary.
- `src/adapters/inbound/editor/suggestion/decorations.ts:38–53,73–99,102–137` — diff construction versus per-edit mapping.
- `src/adapters/inbound/editor/suggestion/session.ts:8–27`, `src/domain/session.ts:32–74`, `src/adapters/inbound/editor/suggestion/client.ts:19–33` — synchronous state cursor, transitions, transport. Read `SPEC.md` and `KANBAN.md`.

## Key Code / findings

1. **Accept can persist different Markdown from what is visible and freeze the next Submit.** With two paragraphs already present, end the first with `We utilize `, bold `amy`, then plain `@example.com` (no trailing space); second paragraph: `Thanks.`. Select both → Improve → Accept → Ask → Improve. `src/adapters/inbound/editor/editor-surface.tsx:94–108,121–128` saves `tr.doc` before dispatch and ignores the accepted update. The installed link plugin appends another transaction: stored `We use **amy**@example.com`, visible `We use [**amy**@example.com](mailto:amy@example.com)`. Now `if (base !== documents.current()) return request(action, instruction)` loops (`src/adapters/inbound/editor/suggestion/flow.ts:108–114`). **Verified:** actual plugins + mocked transport: four flushes, zero new POSTs before a test-only stop. **Fix/test:** `preventAutolink` on the parsed-fragment Accept transaction produced one transaction and equal bytes. Assert post-plugin Markdown equals the commit and the next submit sends once.

2. **A pending result can lose its entire preview.** Improve `We utilize maps.`; delete `utilize` and Undo before the 300 ms save. Wait for Saved, then let the held response arrive. `src/adapters/inbound/editor/suggestion/flow.ts:69–86,136–145` maps the diff through deletion and undo; the decorations do not come back. `src/domain/document.ts:5–13` correctly sees the original bytes/revision. **Verified:** production flow + ProseMirror + mocked fetch: `pending`, zero decorations, Accept changes text to `We use maps.`. **Fix/test:** draw current results directly on the live document/mapped target; remap historical diffs only for stale results. Assert both `del` and `ins` after delete/undo/resolve.

3. **Regenerate or Retry after refinement can undo the writer’s new words.** Improve `We utilize maps. Bring a compass.` → Refine `shorter` → type `printed ` before `maps` in the original → Regenerate. The new request uses the current revision/original but also old replacement history (`src/domain/session.ts:52–67`). The demo shortens that old draft to `We use maps.`, not `We use printed maps.` (`src/adapters/outbound/suggestion/fake.ts:48–52,75–81`); the real prompt directs the same (`src/adapters/outbound/suggestion/prompt.ts:3–5`). Failed refine → edit → Retry shares the cause. Not auto-applied, but the newly stamped preview permits Accept. **Fix/test:** discard replacement history when mapped target bytes changed; keep it for unchanged retries. `e2e/core-flow.spec.ts:86–113` tests refine and regenerate separately; combine them and edit inside the target.

4. **Every content edit with a bar open serializes unrelated blocks**, even once stale. `src/adapters/inbound/editor/suggestion/flow.ts:24–30,141–145` calls `manager.serialize(node.toJSON())` for every top-level node (`src/adapters/inbound/editor/markdown/blocks.ts:13–22`) just to test target existence. Dragging a focused nonempty selection while idle takes the same path (`src/adapters/inbound/editor/suggestion/controls.tsx:32–36`). **Fix/test:** test only the mapped target for sendability; compute document offsets at Ask/send. Spy on serialization while typing outside a small target; retain empty-target dismissal. Sibling LCS runs on a reply, not per keystroke.

5. **A connection drop after headers looks like bad model output.** `src/adapters/inbound/editor/suggestion/client.ts:19–31` maps a failed body read via `catch: invalid`. Mocked errored stream → `InvalidGeneratorOutput`, versus `GeneratorUnavailable` for a drop before headers. **Fix/test:** read text as transport work, then parse/decode separately. Add both the interrupted body and malformed JSON to `tests/adapters/editor/suggestion.test.ts:115–126`. Intentional Cancel suppresses either error.

## Architecture / disproven

The synchronous session identity blocks double-submit across a flush. Invalidating a prior draft during refinement does not send again. Cancel/destroy abort; a late result cannot settle a different request. Whole-block deletion does not retarget the neighbour; cancelling/dismissing a refine after editing cannot resurrect Accept. See `src/adapters/inbound/editor/suggestion/session.ts:14–26`, `src/domain/session.ts:41–51,69–74`, `tests/adapters/editor/suggestion.test.ts:79–111`, `tests/domain/session.test.ts:59–71`.

## Start Here

`src/adapters/inbound/editor/editor-surface.tsx:121–128`: the accepted document must match the post-plugin editor state. No repo edits, browser, benchmark, gate or provider calls. Browser timing and latency remain unmeasured.
