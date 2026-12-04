## Summary

**Round 3 verdict: two recovery blockers remain at `ab2fe14`.** Both occur when readable sync history exists but the opener seeds a new history from older Markdown. In the first case it deletes the only up-to-date copy. The supplied logs record 962 unit, 326 Chromium and 17 shared tests passing; neither sequence below is covered.

## Strengths

- [S1] The exit tests interleave two writers immediately before the storage write, then separately close two real offline tabs and assert that both edits reopen exactly once and no exit keys remain. The Accept and adoption tests use held locks, real keyboard input, and a durable-backup check before closing.
- [S2] The corrupt-hello test checks that neither manuscript changes before retry and that intervening edits converge afterward. The browser tests check actual guest focus, distinct persisted names after reload, and an unreadable sheet—not guest admission—when the pending-key read throws.
- [S3] The pressure-only eviction amendment checks out: the relay selects the least recently used **disconnected** room only at capacity. The tests change the recency order before eviction, confirm refusal when all rooms are active, and decode the reseeded guest’s text.

## Weaknesses

- [W1] **BLOCKER — malformed primary deletes good tab history.** For document `D`, put malformed JSON in its primary entry and a valid tab checkpoint for `D` with Markdown `Old` and sync that decodes to `Newest`. With no relay copy, open `D`. **Expected:** recover `Newest`, even if the damaged-address rule rotates the ID. **Actual:** the non-null primary skips restoration; the opener backs up the malformed primary, creates a new document from `Old`, then removes the checkpoint and drops its sync bytes. See `/Users/and3/.treehouse/chiri-8e776d/3/chiri/src/composition/browser.ts:37-61`. The existing damaged-primary test breaks only the `sync` field in an otherwise valid document envelope.
- [W2] **BLOCKER — legacy primary sidelines an intact exit.** Leave an exit for `D` whose sync contains `Base-B`. Restore the primary to `{id:D, revision:0, markdown:"Base"}` with no `sync` property; open `D` with no tab or relay copy. **Expected:** reopen `Base-B` on the exit’s lineage. **Actual:** the fold seeds a new lineage from `Base`, classifies the intact exit as foreign, backs it up, and clears the exit key. The bytes survive in a backup, but the reopened document omits `-B`. See `/Users/and3/.treehouse/chiri-8e776d/3/chiri/src/adapters/outbound/document/local-storage.ts:189-195,224-245`.

## Questions for Authors

None needed to reproduce either branch.

## Verdict and revision plan

**Hold completion. High confidence from static control flow.** Resolve readable checkpoints before either Markdown fallback. Add one public-open regression per sequence, asserting the reopened text **and lineage**, then verify that the source checkpoint is cleared only after a durable replacement contains its history.

## Inline annotations

> “Merge a saved tab checkpoint as sync data too.”

**[W1]** The rotated-ID branch deletes the checkpoint after saving only its Markdown.

> “Existing exit checkpoints, including the last readable history if the primary is broken, are recovered before seeding.”

**[W2]** The legacy branch seeds first; the newly generated lineage is the reason the existing exit fails the merge.

## Sources

[Specification](file://[MASKED-PATH]