## Verdict

**Hold.** The added `m|aps` regression is fixed, but the original caret-loss finding remains reproducible. Round 2 also introduces a false match that can move the caret thousands of characters when the previous mapping kept it beside the edit.

## Evidence and inline annotations

[S1] `e2e/accessibility.spec.ts:55–56` inserts a marker after accept and checks its position, not just editor focus. Running the production mapping block against ProseMirror `EditorState` reproduced the expected caret at position **9**.

> `const snippet = before.slice(start, end), at = after.indexOf(snippet);`

**[W1] Blocker remains — `src/adapters/inbound/editor/suggestion/flow.ts:144–146`.** Change `maps carefully` in the fixture to `maps in order to plan`, keeping the same 450 repetitions of `notes `. The fake still leaves `maps` intact and unique, but edits wording on both sides. Neither snippet matches. Expected `We use m|aps`; actual position **2720** instead of **9**, just before ` to travel.`

> `if (snippet && at >= 0 && at === after.lastIndexOf(snippet)) {`

**[W2] New blocker — `src/adapters/inbound/editor/suggestion/flow.ts:145–148`.** Use `We utilize red maps ` + the same repeated notes + `in orde|r to travel.` The right snippet is just `r`. That letter was deleted from `order`, but occurs once in the changed output, in `red`. Round 2 lands at **8** (`We use |red maps`); the previous mapping landed at the local edit boundary, **2716**. A unique output match is not evidence that the original text survived.

**Revision priority:** Add both cases. Preserve the caret inside an identifiable surviving word; when the word was deleted, prefer its local edit boundary over a distant character match. Neither fix requires moving the action bar.

## Sources

Reviewed the requested local commit range and installed ProseMirror implementation; no external sources. The reported 325 unit and 13 browser passes were not rerun. The existing AX textbox-value limitation was not reassessed.