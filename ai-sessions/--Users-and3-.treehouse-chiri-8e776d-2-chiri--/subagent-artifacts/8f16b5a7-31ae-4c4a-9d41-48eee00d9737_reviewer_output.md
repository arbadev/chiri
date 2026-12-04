## Summary
**Approve the implementation. No code blockers.** The document handoff runs before a live room update is integrated, not on a storage merge or save acknowledgement. The presence handoff runs on the cursor redraw after a nonlocal awareness change. Neither path changes standalone ProseMirror focus handling.

## Strengths
- **[S1]** An already-settled selection triggers no handoff. For a pending text selection, the binding preserves both anchor and head; it declines to intervene during composition, without editor focus, or with an ambiguous native range.
- **[S2]** The two regressions isolate the causes: one mutes presence and waits for changed text; the other sends no edit and waits for the peer caret to appear in another paragraph. Both then check **where the next character lands in both documents**, not just where the caret appeared. The original concurrent keys, caret assertions and exactly-once convergence check remain.

## Weaknesses
- **[W1] Closeout evidence only:** `KANBAN.md:818–821` marks the card done. The reported 100/100 original-scenario and 33/33 collaboration-file results are from the first candidate; they do not establish the final tree’s gate or secret-scan result.

## Questions for Authors
None on the implementation.

## Verdict
Approve on read-only review. High confidence in the scope and test design; final execution evidence remains separate.

## Revision Plan
No code revision requested. Record final-candidate verification and before/after counts before treating ENG-H14 as closed.

## Inline Annotations
> `if (origin !== received) return;`

**[S1]** The live binding’s save merge uses `fromDisk`, so even a pending native caret does not turn a self-save into a peer-edit handoff.

> `await expect(editor(a).getByRole("paragraph").last().locator(".writer-caret")).toHaveCount(1);`

**[S2]** This waits for the visible consequence of the remote caret move before releasing `selectionchange` and typing. A successful presence POST alone would not prove that ordering.

> `- Status: Done`

**[W1]** Implementation approval is not an attestation that the final loaded-host gate and secret scan passed.

## Sources
[Room event origins](./src/adapters/inbound/editor/collaboration/room.ts) · [Save merge origin](./src/adapters/inbound/editor/collaboration/manuscript.ts) · [Installed Yjs editor binding](./node_modules/@tiptap/y-tiptap/dist/index.js)