## Summary
Read-only review of DSN-7 at `1ae44f4..7bf0fab`. One landing blocker: the caret fix can skip a keyboard return through Documents. The combined wheel-glide and immediate-Tab case is also unproven.

## Strengths
- Copy link uses the loaded document’s address, not the next route’s address. The Forward test checks that the control is absent during the mismatch.
- The instruction checks retain the raw input and block Ask, Refine, quick actions, and Regenerate while it is over the limit.

## Weaknesses
1. **[W1] BLOCKER — Documents can return focus to a hidden caret.** `src/adapters/inbound/editor/suggestion/flow.ts:350–362`, `src/adapters/inbound/editor/documents/menu.tsx:63–66`. With a proposal open, wheel the caret out of view, open Documents with Ctrl/⌘+O, wheel again, and press Escape. Documents focuses the editor and restores the previously obscured scroll position; that change makes the focus microtask skip the caret reveal. The new geometry test only returns via Shift+Tab (`e2e/audit-ui.spec.ts:46–61`). **Fix:** measure after Documents restores scroll, while preserving the intentional Writers **Go** jump.
2. **[W2] MAJOR — Show can scroll a change that the glide already made readable.** `src/adapters/inbound/editor/suggestion/controls.tsx:271–306`. The old path checked visibility at scroll end before requesting a reveal. The new path always calls `flow.show()`, which can reposition a readable line to expose more of the passage (`src/adapters/inbound/editor/suggestion/flow.ts:398–406`). The new test wheels *before* releasing the reply and doesn't establish that scrolling is active when Show is clicked (`e2e/audit-ui.spec.ts:75–91`). **Fix:** only scroll if the first line is obscured, keep the bounded post-Tab check, and reuse the existing trusted-glide fixture to test both inputs together.
3. **[W3] MINOR — A peer joining can drop keyboard focus from Copy link.** `src/adapters/inbound/editor/collaboration/presence.tsx:137–147`. The first peer’s arrival removes the focused button without a focus handoff. **Fix:** only if Copy link held focus, move it to the surviving Writers button without scrolling.
4. **[W4] MINOR — The Model journey no longer checks pointer opening focus.** `e2e/user-journey.spec.ts:1447–1458` replaces click-and-check with Enter and immediate ArrowDown. That adds keyboard coverage but removes the assertion that clicking the trigger focuses the already checked model. **Fix:** retain the pointer assertion alongside the new keyboard case.

## Questions for Authors
None.

## Verdict
Hold for W1. Resolve W2 before treating the scroll acceptance criterion as verified. High confidence in the source-level findings; browser behavior was not rerun.

## Revision Plan
Fix the Documents return and add caret-geometry coverage at both widths. Then cover an actual glide plus immediate Tab, preserve focus on peer arrival, and restore the Model pointer assertion.

## Inline Annotations

> `if (scrollY === y) revealCaret();`

**[W1]** A change in scroll position does not establish that the caret is readable. Documents restores scroll after focusing the editor.

> `flow.show();`

**[W2]** The scroll-end path reaches this call without checking whether the glide already brought the first changed line into view.

> `{invite && !peers.length && <Invitation key={invite} address={invite} shared={shared} />}`

**[W3]** This unmounts a potentially focused control on an awareness update.

> `await page.getByRole("button", { name: luna.name, exact: true }).focus();`

**[W4]** This no longer exercises the pointer-opening path the original assertion covered.

## Sources
- [DSN-7 launch brief](file:///Users/and3/.firstmate-projects/8e776d9a503bd6e79c15f04a833fac9f38923fc13bc3990d8569e2592a32477b/data/chiri-dsn-7/launch-brief.md)
- [Ponytail review skill](file://[MASKED-PATH]