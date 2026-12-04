# Code Context

## Files Retrieved
- `src/adapters/inbound/editor/suggestion/controls.tsx` (40–52, 129–157, 260–337, 378–395): Tab routing, readable geometry, scroll lifecycle, floating Show, shared Refine form.
- `src/adapters/inbound/editor/suggestion/flow.ts` (120–140, 304–339, 347–395): stale transition, caret restoration, reveal.
- `src/adapters/inbound/editor/editor-surface.module.css` (3–4, 188–216, 263–274), `src/adapters/inbound/editor/suggestion/suggestion.module.css` (6–15): sticky header/slip, mobile dock, floating button leaves flex layout.
- `e2e/editor-polish.spec.ts` (868–945, 952–988, 1050–1102, 1135–1171): quiet reply, still-first-frame, glide, missing scrollend, focus handoff, tall deletions.

## Key Code
- Shift+Tab already routes Refine → `focusText()`; that only calls `view.focus()`. Measure `coordsAtPos(selection.head)` **after** the inherited-selection microtask, then minimally scroll into the visible strip (header bottom to viewport/overlapping bar top). Preserve selection logic. Repeat once after the first local pending→stale render if editor still owns focus; the same form survives but its notice/buttons alter height. Do not attach persistent caret-following or run this for remote edits or a focused Refine input.
- `check()` irreversibly latches `lastSeen` on transient scroll geometry and disconnects its observer. Defer passive retirement during motion, then remeasure at settled geometry; keep the explicit Show deadline across pending→stale. Immediate forward Tab from floating Show is native and can scroll its in-flow successor into view; don't trap/reorder Tab or reclaim focus after it has moved. Avoid corrective scroll for passive sightings; for explicit Show, verify after removal/layout if needed, scoped to that request and yielding to fresh user scrolling.

## Architecture
Share the first changed **text-line** geometry between visibility and reveal: `changeInView` uses a text Range, `reveal` uses the wrapper's first rect (possibly an entire deleted block). Keep H13's still-first-frame reveal and pointer/group vs keyboard/Refine handoff when Show actually holds focus. Observer ordering and native Tab scrolling are inferred, not browser-confirmed.

## Start Here
`src/adapters/inbound/editor/suggestion/controls.tsx:265–320` for retirement; `src/adapters/inbound/editor/suggestion/flow.ts:332–395` for caret/reveal.
