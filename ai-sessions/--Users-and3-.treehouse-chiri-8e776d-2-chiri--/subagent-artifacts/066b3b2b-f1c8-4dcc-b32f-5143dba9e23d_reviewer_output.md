## Summary

**Hold `538dc28` for one reproducible focus defect.** Accept returns keyboard focus to the editor, but it can move the caret thousands of characters away from an unchanged word. The next keystroke then edits the wrong passage.

## Strengths

- The recorded gate went from **323 unit + 9 e2e** to **323 unit + 10 e2e**. No existing test or gate configuration changed. The new test checks where typing lands after Accept, not just which element has focus.
- At **360 × 740**, the prompt and pending bars reach both screen edges and the bottom. All six prompt controls and all three pending controls fit without horizontal overflow and measure **44 px high**. The focus-ring evidence shows a 2 px solid outline on Refine, Accept and Reject in both themes.
- The Chromium accessibility tree exposes the polite arrival message with its rationale, deletion with its text, insertion with the description “use,” named action buttons, and a named assertive failure alert. The running-page Hallmark log reports only the writing-area caret finding covered by the waiver.

## Weaknesses

- **[W1] MAJOR — Accept loses an interior caret.** `src/adapters/inbound/editor/suggestion/flow.ts:132–134` treats every `ChangeSet` range as one contiguous edit. The installed library can coalesce two distant edits and the unchanged prose between them. In a read-only probe using the production mapping expressions, a valid 2,745-character paragraph changed `utilize` to `use` near the start and `in order to` to `to` near the end. A caret inside the untouched word `maps` mapped from position **13 to 2722**, instead of **9**. `e2e/accessibility.spec.ts:17` places the caret at paragraph end, so it misses this case.
- **[W2] MINOR — the document’s accessible value includes action-bar text.** In `semantic-review-ax.txt`, the value of “Document text” includes the rationale and “Accept / Reject” between draft paragraphs. The controls are separately exposed, so this is **not** a missing-button finding. It is a pre-existing consequence of mounting the bar inside the textbox, worth distinguishing from a claim that assistive technology reads only the draft.

## Questions for Authors

- **[Q1]** Is the textbox-value pollution tracked separately? The AX snapshot establishes what Chromium exposes, not exactly what a screen reader speaks.

## Verdict

**Revise W1 before sign-off.** High confidence in the mapping defect: it reproduced against the installed dependencies without a browser. No mobile layout or control-focus blocker found in the supplied captures. The caret waiver does not need to be extended.

## Revision Plan

1. Add an interior-caret regression: use `"We utilize" + " maps carefully " + "notes ".repeat(450) + "in order to travel."`, place the caret after the `m` in `maps`, accept the fake’s tightening, and type a marker. Assert the marker splits `maps`. Fix selection mapping without changing the accepted fragment or undo history.
2. Record W2 as an accessibility limitation; if moving the controls outside the textbox requires broader editor changes, track that separately rather than expanding DSN-2.

## Inline Annotations

> `tr.setSelection(editor.state.selection.map(tr.doc, positions));`

**[W1]** A valid ProseMirror position can still be the wrong writing position. Preserve a surviving text anchor when the diff has coalesced its surrounding edits.

> `return createPortal(controls, flow.bar);`

**[W2]** The snapshot shows both effects of this placement: named, reachable controls and their text included in the document value.

## Sources

[Accept implementation](file://[MASKED-PATH]