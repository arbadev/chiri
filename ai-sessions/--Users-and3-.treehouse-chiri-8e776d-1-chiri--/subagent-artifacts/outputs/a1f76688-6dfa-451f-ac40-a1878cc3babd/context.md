# Code Context

DSN-F1 · `6f7a2c63` · static scout; none of the five candidates below was run.

## Files Retrieved

- `SPEC.md:65-78,105-110,128-144,173-193,288-292` — scope, explicit consent, quiet arrivals, keyboard and focus contracts.
- `src/content/starter.md:3-5`; `src/adapters/inbound/editor/copy.ts:4-22,40-41` — the actual selection and the words the writer sees. Source handlers and nearest e2e coverage are cited per repro.

## Key Code — ranked repros

1. **Holding Accept can commit an unseen reply.** Select “A number of” → Ask AI → Improve. Hold Ctrl/⌘ Enter during “Working on it…” and keep it down across the demo reply. Before a fresh keypress, expect unchanged Markdown and revision, with the proposal still pending (`SPEC.md:105-110,178-181`). `src/adapters/inbound/editor/suggestion/controls.tsx:22-37` reads the state on **each** keydown without checking `event.repeat`; the first pending-state repeat calls `flow.accept()`. `e2e/accept-key.spec.ts:26-48` releases the chord, delivers the reply, then presses the chord afresh.

2. **A phone selection may widen to a paragraph before Ask opens.** Long-press “number” in the starter, drag the native handles to “A number of”, then tap Ask AI once and choose Improve. Expect just those three words marked as the focus and replaced by “Several” in the preview (`SPEC.md:69-78`). The bubble depends on focus/selection, prevents default on **mouse** down, and `ask()` rereads the selection on click (`src/adapters/inbound/editor/suggestion/controls.tsx:97-105`; `src/adapters/inbound/editor/suggestion/flow.ts:151-159`). Check for an intercepted tap or lost range. Phone placement uses a Tiptap range; first-run uses a DOM range and click (`e2e/editor-polish.spec.ts:73-84,818-835`; `e2e/first-run.spec.ts:19-32`; `e2e/select-text.ts:4-10`).

3. **An already-stale reply may arrive silently.** With a screen reader, ask Improve at a paragraph caret. While waiting, append a word to that passage, then type a screen away in another paragraph. Expect no jump and a polite indication that the passage changed—not an invitation to accept (`SPEC.md:131-144,288-292`). The persistent announcement renders only for `pending`; `stale` mounts a status already containing its text (`src/adapters/inbound/editor/editor-surface.tsx:347-352`; `src/adapters/inbound/editor/suggestion/controls.tsx:107-108,199-205`). `e2e/stale-passage.spec.ts:70-75,137-145` checks visible wording; `e2e/editor-polish.spec.ts:530-549` checks the polite region for pending. Actual speech needs verification.

4. **Rotating an open Documents slip can invert Tab behavior.** At 360px open Documents with Ctrl/⌘ O, turn to landscape wider than 40rem with its field still focused, then Tab. Expect the now-floating slip to close and focus to move on. Reverse the resize: the dock should retain focus (`SPEC.md:189-193`). CSS changes live; `slip.docked` is captured on open and later controls Tab (`src/adapters/inbound/editor/documents/documents.module.css:84-97`; `src/adapters/inbound/editor/documents/menu.tsx:60-69,185-192`). `e2e/document-menu.spec.ts:376-405,413-426` covers each starting width separately.

5. **“Show change” can return after the writer has seen that change.** Ask Improve on a multi-screen paragraph starting “We utilize…”. Type in a distant block while waiting. Press Show change, confirm it disappears, then scroll to the far end of the **same target paragraph** and append a word. Expect stale controls, but no second Show change for the already-viewed diff (`SPEC.md:131-144`). Stale retains the suggestion; the bar remounts by state, resetting `seen` (`src/domain/session.ts:58-61`; `src/adapters/inbound/editor/suggestion/controls.tsx:107-108,126-150`). The nearest stale test edits with the first change still on screen (`e2e/editor-polish.spec.ts:737-759`).

## Architecture

The editor captures document keydowns before dispatching to the current suggestion state (`src/adapters/inbound/editor/editor-surface.tsx:98-105`). Documents handles its own keys earlier, on the window (`src/adapters/inbound/editor/documents/menu.tsx:98-129`).

## Start Here

`e2e/accept-key.spec.ts:26-48`: it already holds the fake reply and checks the stored revision. The missing variable is whether Enter is released before the reply.
