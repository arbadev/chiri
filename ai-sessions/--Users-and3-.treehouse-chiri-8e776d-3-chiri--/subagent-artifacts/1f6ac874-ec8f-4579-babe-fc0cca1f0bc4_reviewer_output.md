## Summary

**Three findings at `d8aa1ff`: two blockers and one memory-library failure.** The new outage tests check the stored words and revision, not just the editor’s Saved indicator. They do not cover restoration while the leave prompt is open, or recovery from a shared checkpoint with no verifiable document ID.

## Weaknesses

1. **[W1] Blocker — shared recovery can disclose text without a matching document ID.** `src/adapters/outbound/document/local-storage.ts:26-29,182` rejects a *different string* ID, but accepts a missing or non-string ID. Put `{"markdown":"private words"}` under a shared pending key and open that address: after backup succeeds, `src/composition/browser.ts:309` passes those words to the recovery notice, which displays their title or opening and offers the full text. `SPEC.md:736` requires a positive ID match. Preserve the backup, but do not expose shared checkpoint text without that match.
2. **[W2] Blocker — automatic retry can save edits the writer chooses to discard.** `src/adapters/inbound/editor/editor-surface.tsx:381-396,538-557`: a failed leave flush arms the retry timer and opens **Leave without saving**. Restore storage while the prompt is open: the timer can commit the words before the writer chooses Leave. `drop()` clears the checkpoint, not the committed revision, so returning shows the supposedly discarded words. This contradicts the behavior asserted at `e2e/documents.spec.ts:274-285`. Suspend ordinary retries during the decision; resume on Stay, cancel on discard.
3. **[W3] Major — a durable list failure hides known memory-only notes.** `src/composition/browser.ts:202-208` reads the memory rows successfully, then loses them if the durable list fails. For example, create a named memory-only note after a refused write, switch away, then deny storage enumeration. `src/adapters/inbound/editor/documents/menu.tsx:76-79` receives only `"unreadable"`; the writer cannot find the note by name although the page still holds it. Return the known rows when durable enumeration fails, without implying the durable library is empty.

## Strengths

- **[S1]** `tests/shared/restart.proof.ts:23-49` crosses app/database outage with one/two writers, verifies the tab checkpoint during failure, then checks exact stored Markdown, lineage, revision advancement and the editor’s reported revision after restoration.
- **[S2]** `src/composition/browser.ts:28-30` uses one page-level unload handler with stable identity and no captured editor. Repeated memory-note visits do not accumulate distinct listeners through this path.

## Questions for Authors

None needed to act on these findings.

## Verdict and revision plan

Fix W1 and W2 before landing, then preserve discoverability under W3. Add one regression for each: an ownerless shared checkpoint whose backup succeeds; restoration with the leave prompt held open through a retry interval; and a memory note searched after durable enumeration fails. **Confidence: high in the source traces; no runtime reproduction claimed.**

## Inline annotations

> `if (typeof record?.id === "string" && record.id !== id) return null;`

**[W1]** This rules out a known mismatch, not an unknown owner. Apply the stricter matching rule to shared checkpoints without removing the supported local raw-backup fallback.

> `if (dirty && !exited && !retiring && !editor.isDestroyed && !locked.current) void flush();`

**[W2]** All of these conditions can permit a retry while the discard decision is pending.

> `const stored = yield* listDocuments().pipe(Effect.provide(page.layer));`

**[W3]** A failure here exits before the already-read `unsaved` rows reach the menu.

## Sources

[Storage adapter](./src/adapters/outbound/document/local-storage.ts) · [Editor save and leave paths](./src/adapters/inbound/editor/editor-surface.tsx) · [Browser composition](./src/composition/browser.ts) · [Documents menu](./src/adapters/inbound/editor/documents/menu.tsx) · [Specification](./SPEC.md) · [Leave regression](./e2e/documents.spec.ts) · [Outage proof](./tests/shared/restart.proof.ts). No external sources.