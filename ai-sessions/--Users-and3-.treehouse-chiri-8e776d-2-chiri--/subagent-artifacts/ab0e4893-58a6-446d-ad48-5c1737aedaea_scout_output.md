# Code Context

**A=7 is exactly the caret after A’s own `ABCDEF`: PM position 1 plus six characters.** In `e2e/collaboration.spec.ts:44–54`, the opposite-end edit and text convergence checks precede simultaneous `Meta+ArrowUp` presses. The failing poll reads **PM state**, not the native selection. A sustained 7 fits either a native move that never happened or one that was overwritten before PM recorded it. It does not, by itself, establish a Yjs mapping error.

## Files retrieved and key code

| Path and lines | Relevant behavior |
|---|---|
| `e2e/collaboration.spec.ts:9–22,40–61` | `enter()` checks `activeElement`; focus is not rechecked before the second navigation. Text equality proves content convergence, not that caret decorations or DOM selection events have settled. |
| `src/adapters/outbound/collaboration/sse.ts:97–136`; `src/adapters/inbound/editor/collaboration/room.ts:68–84,95–100` | Outgoing updates have a 30 ms batching path. Incoming document updates call `Y.applyUpdate`; presence calls `applyAwarenessUpdate` separately. |
| `node_modules/@tiptap/y-tiptap/src/lib/utils/binding/ProsemirrorBinding.ts:75–88,401–436`; `node_modules/@tiptap/y-tiptap/src/lib/utils/positions/getRelativeSelection.ts:10–32` | Before a Y transaction, `getRelativeSelection(this, this.view.state)` captures PM endpoints, **not DOM endpoints**. A document change can rebuild content, restore those endpoints, then dispatch. |
| `node_modules/@tiptap/y-tiptap/src/lib/utils/positions/restoreRelativeSelection.ts:65–90` | Restoration resolves relative endpoints, considers the previous document and absolute endpoints, then sets the text selection. Distinguish capturing 7 from capturing 1 and restoring 7. |
| `node_modules/prosemirror-view/src/selection.ts:74–106,109–140` | Native `selectionchange` reads the selection and flushes the DOM observer; focus gates the read. In the reverse direction, PM can write its state selection back to the DOM. |
| `node_modules/@tiptap/y-tiptap/src/lib/plugins/yCursorPlugin.ts:229`; `node_modules/@tiptap/y-tiptap/src/lib/plugins/setMeta.ts:19–27,40–51`; `src/adapters/inbound/editor/collaboration/binding.ts:44–57` | Awareness schedules a zero-delay metadata transaction using **current** PM state. It does not explicitly move the local selection, but a caret decoration redraw can coincide with an unconsumed native move. |

## Start here: distinguish the first divergence

At `e2e/collaboration.spec.ts:49–54`, install a **passive, page-local event buffer** before the first typing phase. Record keydown/keyup (target, modifiers, `defaultPrevented` after propagation), focusin/out, `selectionchange`, and PM transactions (old/new head, `docChanged`, selection set, sync/cursor meta). At each point record `document.hasFocus()`, active element, and native focus endpoint **mapped with `view.posAtDOM`**, not raw `focusOffset`: a peer caret can split a text node. Dump after failure rather than logging across Playwright on each event.

- **No native 1:** inspect which element received A’s chord, whether it was canceled, and platform navigation semantics. Contrast serial A-then-B navigation with the simultaneous presses, keeping both typing phases concurrent. If this is a harness focus/platform issue, change only test positioning: focus each editor and use its platform’s real document-start chord. Do not replace typing or the position assertion.
- **Native 1, PM 7, then native 7:** identify the first intervening transaction. A cursor-meta-only redraw points to awareness/DOM reconciliation; a document-changing sync transaction points to pre-update PM capture. Correct the proven boundary so a focused, pending native selection is consumed **before** the redraw/capture. Do not import an unfocused DOM selection or fix it with a sleep.
- **PM reaches 1, then sync returns it to 7:** inspect captured `absHead`, resolved relative head, restored `tr.selection.head`, and actual changed content. If capture was 1 but restoration yields 7 with no legitimate insertion before it, target the binding restore path. If there was no document-changing sync transaction, leave Yjs mapping alone.