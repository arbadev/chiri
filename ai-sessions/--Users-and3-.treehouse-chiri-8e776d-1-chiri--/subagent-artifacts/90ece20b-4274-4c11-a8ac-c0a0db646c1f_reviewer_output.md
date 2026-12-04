## Summary

**Two blockers for ENG-S3:** Shift-click can select the wrong words on return to the manuscript, and a long reply can put keyboard focus on a Refine field that is clipped out of the mobile dock. Both are regressions identified by tracing the diff and connected code, not by running a browser.

## Strengths

- **[S1]** The held-Enter path has an explicit handoff: the bar claims bare Enter on non-controls before document capture records ownership, and document capture suppresses repeats after focus moves (`src/adapters/inbound/editor/suggestion/flow.ts:264-269`, `src/adapters/inbound/editor/editor-surface.tsx:100-109`). The changed tests use real keys across arrival, including fresh Enter, Backspace, Delete, and `shorter`, and check both editor Markdown and the saved draft (`e2e/accept-key.spec.ts:15-76`).
- **[S2]** Canceling a refinement or dismissing its failure restores the prior suggestion without unconditionally pulling focus back to the manuscript. I found no separate blocker in the restore path (`src/domain/session.ts:48-56,84-100`, `src/adapters/inbound/editor/suggestion/flow.ts:105-124,167-177`).

## Weaknesses

- **[W1] BLOCKER — Shift-click extends from the wrong endpoint.** The new editor `focus` listener collapses the inherited selection to its head (`src/adapters/inbound/editor/suggestion/flow.ts:256-263`). ProseMirror focuses the manuscript on `mousedown` *before* it reads the selection anchor for Shift-click (`node_modules/prosemirror-view/src/input.ts:354-364,399-409,513-525`). To reproduce, select `A number of` left-to-right in the starter draft, open Ask, send a delayed request, then Shift-click just after `neighbors` while the bar owns focus. The selection should include `A number of`; it starts after `of` instead. Backspace or typing then edits the wrong range. The current test covers keyboard return and a later Select All, not pointer extension (`e2e/accept-key.spec.ts:93-116`).
- **[W2] BLOCKER — Refine can receive keys while completely out of view.** Arrival focuses Refine with `preventScroll: true`, below the rationale inside a fixed, scrollable dock capped at `45dvh` (`src/adapters/inbound/editor/suggestion/controls.tsx:129-135,205-210`, `src/adapters/inbound/editor/editor-surface.module.css:185-195`). The reveal code scrolls the page, not the dock (`src/adapters/inbound/editor/suggestion/flow.ts:271-306`). To reproduce, use a 360×360 viewport, repeat the existing scripted long rationale four times, submit with Enter, then type `shorter` without clicking. Refine can own focus and receive the text below the dock’s clipping edge. The existing mobile test measures the dock and passage, not the focused field (`e2e/user-journey.spec.ts:94-98,397-411,1032-1079`).
- **[W3] OPTIONAL — A successful save can drop focus from the blocked bar.** Recovery removes the focused `save-blocked` paragraph without moving focus to an enabled control (`src/adapters/inbound/editor/suggestion/controls.tsx:129-135,187`, `src/adapters/inbound/editor/editor-surface.tsx:220-239`). This predates ENG-S3. Extend the existing refused-save test: allow writes again, hold the recovery save lock, edit elsewhere, Tab to the blocked reason, then release the lock. The current test checks focus going *into* the blocked state but not coming out (`e2e/save-states.spec.ts:255-282`).

## Questions for Authors

- **[Q1]** On save recovery, should focus return to the previously disabled control or to the bar’s first enabled control? Either is preferable to losing it.

## Verdict

**Revise before marking ENG-S3 done.** W1 violates deliberate selection behavior; W2 violates visible keyboard focus. High confidence in the source-level mechanisms; browser reproduction remains unverified.

## Revision Plan

1. Preserve the original anchor for Shift-click while keeping the inherited-selection collapse on keyboard return. Add a real Shift-click regression test that checks the range and resulting edit.
2. Bring the focused control into view within the dock without moving the manuscript unnecessarily. Add a narrow, short-viewport test that checks the field and focus ring against the dock’s clipping bounds, not just `toBeFocused()`.
3. Optionally restore focus on save recovery and cover it with the existing lock fixture.

## Inline Annotations

> `view.dispatch(state.tr.setSelection(caret));`

**[W1] BLOCKER:** This runs on pointer-initiated focus too, before ProseMirror reads the Shift-click anchor (`src/adapters/inbound/editor/suggestion/flow.ts:262`).

> `{ preventScroll: true, focusVisible: true }`

**[W2] BLOCKER:** A focus ring does not make a clipped input visible (`src/adapters/inbound/editor/suggestion/controls.tsx:133`).

> `const why = waits &&`

**[W3] OPTIONAL:** Recovery removes this focus target; neither branch of the layout effect provides a successor (`src/adapters/inbound/editor/suggestion/controls.tsx:129-135,187`).

## Sources

- [Installed ProseMirror pointer handling](file:///Users/and3/.treehouse/chiri-8e776d/1/chiri/node_modules/prosemirror-view/src/input.ts)
- [Installed Tiptap focus event bridge](file://[MASKED-PATH]

No edits, browser, server, or gate runs. The repros above are source-derived.