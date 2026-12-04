ENG-12: **No reproducible must-fix found** in `1ae44f4..e2d61f2` on `fm/chiri-eng-12`. The change fixes the ordering that allowed Accept to save words neither writer wrote: it merges the stored history and checks the mapped passage **before** staging the proposal. I would proceed to the parent’s final checks.

| Criterion | Verdict | Evidence |
|---|---|---|
| 1. Stale Accept never writes the proposal | Pass on review | Both stores use `saveMerged`. A known revision conflict restarts at the read and creates a fresh candidate. The local and shared browser cases withhold B’s live update, then check that A sees stale and B’s stored Markdown, revision, and sync bytes remain unchanged. The conflict unit case checks that no second proposal write occurs. |
| 2. Existing guarantees | Pass on review; full regression run pending | An edit elsewhere is merged, not treated as a passage conflict. Unknown shared outcomes go through read-back and, when needed, a fence using **unchanged stored bytes**, not another proposal. The private fork and echo guard survive until confirmation; the confirmed edit remains one Undo unit. The existing attribution fixtures still test attribution, not mapping. `first-shared.log` records seven targeted passes. |
| 3. Rule testable without a browser | Pass | `carrySuggestion` compares the mapped passage with the original in domain code. `tests/application/documents.test.ts:67–88` exercises that comparison after a competing write. An import-boundary check could pass with the old ordering: the same modules were allowed to call each other whether staging happened before or after reading disk. |
| 4. Canonical size at offer and Accept | Pass on review | Ordinary raw output has an independent draft limit. The editor measures the serialized **whole document** after the same replacement and list joins it will apply; Accept rechecks against the merged document. That accounts for numbering changes outside the target and joins that shrink the result. `green-joined.log` records the boundary case passing; `native-keys.log` records a 99,991-character document reaching exactly 100,000 and accepting another assistance request. No cap was added to local manual writing. |
| 5. SPEC matches behavior | Pass | Sections 4 and 9.3 distinguish a stored edit from one neither received nor stored. The latter cannot be checked. The existing limits on ambiguous passage mapping and deletion attribution remain explicit. |

**Inline review notes**

> `const candidate = history.proposal ? history.proposal() : history.snapshot();`

`src/application/documents.ts`: this runs **inside** the retry attempt, after `history.mergeRecord(prior.sync)`. The placement, not just the callback signature, is what protects the second attempt.

> `try { return live.merge(prior.held, fromDisk); } finally { prior.destroy(); }`

`src/adapters/inbound/editor/collaboration/shared-accept.ts`: optional cleanup only. `Manuscript.mergeRecord` already owns the read/merge/destroy sequence. If consolidating them later, preserve the explicit `fromDisk` origin used by the binding. No change needed to land this fix.

**Sources:** Named worktree, launch brief, and the seven supplied evidence logs. No external sources or services used.