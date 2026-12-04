## Summary

**ENG-H14 has one demonstrated scope blocker:** a successful solo save can trigger the new selection handoff. The peer-document path itself is consistent with the pinned Yjs/y-tiptap ordering. The presence path is plausible, but the tests do not isolate it.

## Strengths

- **[S1] The document handoff is not too late.** Yjs installs the outer transaction, emits `beforeAllTransactions`, then `beforeTransaction`, then runs the update body (`node_modules/yjs/src/utils/Transaction.js:422–432`). y-tiptap initially captures the **old** PM selection. In a populated manuscript, the selection-only dispatch then runs the sync plugin’s view update inside that same Y transaction, refreshing the relative selection **before** incoming content integrates. The observer subsequently restores the refreshed selection (`node_modules/@tiptap/y-tiptap/src/lib/plugins/ySyncPlugin.ts:137–168`; `node_modules/@tiptap/y-tiptap/src/lib/utils/binding/ProsemirrorBinding.ts:77–87,405–426,448–453`). This is pinned behavior, not an argument for touching binding internals.
- **[S2] The original signal is retained.** `e2e/collaboration.spec.ts:44–63` still has concurrent real keys, both PM-head checks, exactly-once convergence and the stability check. The muted-presence prefix test checks where the *next character* lands in both copies, not just whether the caret looks right. The separate pointer test exercises a real paragraph change.

## Weaknesses

- **[W1] BLOCKER — `fromDisk` does not mean peer.** `src/adapters/inbound/editor/collaboration/manuscript.ts:53–64` applies the saved fork back to the live document after every successful save, even with no competing writer. Yjs enters `transact` before decoding whether any structs are new (`node_modules/yjs/src/utils/encoding.js:382–396`). With a focused pending move, `src/adapters/inbound/editor/collaboration/binding.ts:78–81` therefore dispatches a selection transaction on a **local no-op save**. Tiptap can emit `selectionUpdate` from that dispatch; `src/adapters/inbound/editor/suggestion/flow.ts:328–335` consumes that event. Local confirmed Accept also feeds back `fromDisk` (`src/adapters/inbound/editor/editor-surface.tsx:429–432`). This establishes changed behavior outside the approved scope, **not** demonstrated text loss.
- **[W2] MAJOR evidence gap — both prefix variants deliver a document edit.** `e2e/collaboration.spec.ts:370–389` isolates document-only when presence is muted, but with presence enabled the document hook can still rescue the selection first. Neither that test nor the pointer test would reliably catch deleting just the presence handoff. Reported red/green repeats establish the regression and exercised outcomes, not independent necessity of each branch.
- **[W3] Compatibility risk — public key, undocumented payload dependency.** `src/adapters/inbound/editor/collaboration/binding.ts:88` checks `.awarenessUpdated`. The pinned cursor plugin writes it, but the exported key is typed for `DecorationSet`, not a public metadata shape. This is not a demonstrated failure on the pin. Testing for metadata on the exported key while retaining the nonlocal-awareness latch avoids depending on that field; the pinned cursor plugin uses that key for its redraw.
- **[W4] MINOR — focus-limit wording overstates the pin.** `SPEC.md:696` says PM ignores the jump within 200 ms. The branch also requires a qualifying collapsed selection at start and other observer conditions; once taken it clears `lastFocus` (`node_modules/prosemirror-view/src/domobserver.ts:158–169`). “Can restore the previous selection” is more accurate. The paragraph-two click is a better setup than relying on initial keyboard focus; no production recovery change is warranted.

## Questions for Authors

- **[Q1]** Does ENG-H14 require handling an actual competing-tab merge delivered through storage, in addition to room updates? Removing `fromDisk` is the smallest binding-only scope correction for room peers. It also excludes genuine storage conflict merges; do not silently equate those with solo echoes. At this pre-body hook, origin alone cannot distinguish them.
- **[Q2]** Can the presence-only regression wait for an observed peer decoration change while A’s `selectionchange` is held, with B moving its caret **without typing**? Then release and assert A’s next key in both copies.
- **[Q3]** For non-text selections, `binding.ts:25–30` checks inline parents, not selection kind or range count. Separate anchor/head preserves ordinary backward text ranges. But DOM endpoints that are visually equivalent to a settled non-text selection can map differently; inline endpoints alone do not establish a pending text move. No corruption was demonstrated. `hasFocus()` and `view.composing` exclude ordinary suggestion-control focus and active composition; I found no basis for adding a focus listener or IME workaround.

## Verdict

**Revise the trigger before sign-off.** High confidence in the solo-save counterexample and pinned ordering; no demonstrated failure for backward ranges, IME, suggestion focus, or ordinary peer mapping. The supplied evidence was baseline red 3/3 and five-repeat path/pointer passes. I did not independently verify the revised focus test, original 100/100 with two workers, or loaded gate and scan. `KANBAN.md:818` saying “Done” is not evidence of those results.

## Revision Plan

1. Narrow the pre-handoff trigger; add a solo-save negative control with a held pending selection. Assert the save echo does **not** adopt it before the normal native event. Do not alter save, relay or PM focus recovery.
2. Isolate the presence-only redraw and drop the metadata payload-field dependency. Keep the existing document-only and pointer cases.
3. Qualify the SPEC sentence and attach the outstanding run evidence. Avoid a broader selection decoder or upstream fork absent a reproduced failure.

## Inline Annotations

> `if (origin !== received && origin !== fromDisk) return;`

**[W1]** `fromDisk` admits an ordinary local save echo before Yjs knows the update is empty.

> `await b.keyboard.type("Before ");`

**[W2]** This runs in both variants, so the presence-enabled run cannot attribute success to the presence hook.

> `if (peerPresence && transaction.getMeta(yCursorPluginKey)?.awarenessUpdated) {`

**[W3]** The public key suffices to identify this pinned redraw; the payload-field check adds coupling.

> “the editor library ignores a jump to the very start of the document within 200 ms of gaining focus”

**[W4]** Describe conditional, one-shot recovery rather than a blanket keyboard rule.

## Sources

Local installed sources cited inline were inspected; no external URLs or APIs were accessed.