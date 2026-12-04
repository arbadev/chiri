## Summary
**Hold `e6c61cf`.** The database can decide a submitted Accept correctly while the originating editor reports the wrong outcome. Two other paths mishandle the author's raw typing: explicit discard can restore it, and reload can lose it. These are static reproductions, not failures I observed by running a browser.

## Strengths
- [S1] `src/adapters/outbound/document/postgres.ts:13–20,59–64` adds nullable history to existing rows and updates Markdown and history together under one revision check. `tests/shared/restart.proof.ts:32–40,70–78` checks original lineage, occurrence counts, and history projection after restart, including a fresh guest.
- [S2] `src/adapters/inbound/editor/collaboration/shared-accept.ts:31–45` reads back an ambiguous write and can fence the original revision without an inverse. `src/adapters/inbound/editor/suggestion/flow.ts:287–294` closes the stale bar on the confirmed callback. The supplied exact-head logs report 20 PostgreSQL, 2 race, 4 order, 33 shared and 1 restart tests passing. These results do not exercise the three paths below.

## Weaknesses
- [W1] **Blocker — Back then Stay ends a submitted Accept without a store decision.** Use an in-app prior history entry. Let the PUT commit, drop its reply, and keep history GETs unavailable. Press browser Back and leave the Stay dialog open through a retry. `src/adapters/inbound/editor/editor-surface.tsx:205,221,477` passes URL equality as recovery liveness. `popstate` already sees the new URL; the original view remains mounted until the guard resolves (`:694–715,725–730`). `src/adapters/inbound/editor/collaboration/shared-accept.ts:31–33,45–47` now exits with an error without reading or fencing the row. The editor reports refusal and unlocks (`src/adapters/inbound/editor/editor-surface.tsx:378–387,485–487`). Choose Stay and restore connectivity: there is no outstanding readback, although PostgreSQL accepted the change. The menu-based Stay at `tests/shared/documents.browser.ts:342–345` does not change the URL while the guard is up.
- [W2] **Major — Leave without saving re-creates discarded typing.** With the PUT answer unknown and storage checks offline, type `!` elsewhere with no relay peer. Open another document via the menu and choose Leave without saving. `src/adapters/inbound/editor/editor-surface.tsx:548–552,706–715` clears the checkpoint before unmount. But the locked destroy handler (`:512–515`) calls `needsDraft()` (`:365–367`), which still sees the `!` and writes the checkpoint again. Reopen in the same tab: `src/composition/browser.ts:259–269` reads it; `src/adapters/inbound/editor/editor-surface.tsx:251–264,295,320,452` merges it and schedules a save. The `!` can become durable despite explicit discard, even when neither the PUT nor a peer had those words.
- [W3] **Major — reload loses an independent insertion when visible Markdown returns to baseline.** Keep the Accept unknown and A disconnected from the relay. Elsewhere in `Notes.`, A backspaces the original period and types a new period in a separate transaction. B, still on the original history, deletes only the original period and saves. A's new period should survive. A's `changed` handler marked the live history dirty and checkpointed it (`src/adapters/inbound/editor/editor-surface.tsx:409–415`), but on pagehide `:445–450` clears that checkpoint: `:354,365–367` compares projected Markdown, and `src/domain/document.ts:24–25` returns the saved object for equal text. Reopen A without its old relay state: only B's deletion remains. This is lost author input, not a request for persistent Undo.

## Questions for Authors
None blocking diagnosis. The branch can answer each finding with a targeted regression.

## Verdict
Do not land before these paths are fixed. High confidence in the traced branches; browser timing and actual persisted outcomes were not independently executed.

## Revision Plan
1. Keep pre-submit address guards, but tie **post-submit** readback and confirmed application to ownership of the mounted view, not the address bar. Test real Back → wait through failed history read → Stay → reconnect; expect one confirmed edit and no premature unlock.
2. Make explicit discard authoritative at teardown. Test menu Leave with unreplicated raw typing, then reopen; neither the checkpoint nor the stored text should contain that typing.
3. Decide whether to keep raw typing from uncommitted **live history**, not Markdown equality. The staged Accept must remain private. Test the two-period-identity scenario on reload; the replacement period should survive once, and Undo should start fresh. This live-history state can also be cleared explicitly on discard for W2.

## Inline Annotations
> `const stillHere = () => !editor.isDestroyed && (!shared || here() === expectedAddress);`

**[W1]** `src/adapters/inbound/editor/editor-surface.tsx:205`: correct distinction for an opening response; wrong lifetime for a wire-submitted write when Back is reversible with Stay.

> `if (shared && locked.current) { if (needsDraft()) stashDraft(); exited = true; }`

**[W2]** `src/adapters/inbound/editor/editor-surface.tsx:513`: teardown has no indication the user just discarded the same draft.

> `if (accepting) return current() !== saved;`

**[W3]** `src/adapters/inbound/editor/editor-surface.tsx:366`: unchanged Markdown is not unchanged Y history. The two periods have different identities.

## Sources
Local base `4ac3b8280aa4d85631cfca8f016837e2008fbc62` → head `e6c61cfbe31a795ee13f50223d3832822ad2960e`; supplied patch and Git diff had the same stable patch ID. Criteria: [launch brief](launch-brief.md), [decision](lead-decision-commit-witness.md), and current task clarification. Supplied evidence: [validation](validation-e6c61cf.log), [shared](shared-e6c61cf.log), [restart](restart-proof-e6c61cf.log), [repeat](repeat-shared-e6c61cf.log). No external sources or new test runs. Full gate and repeated proof had no final pass in the logs at inspection; no claim about their final outcome.