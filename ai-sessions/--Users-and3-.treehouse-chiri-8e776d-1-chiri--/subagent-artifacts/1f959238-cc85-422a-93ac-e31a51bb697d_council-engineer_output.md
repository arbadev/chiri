{
  "responses": [
    {
      "claimId": "U",
      "disposition": "accept",
      "reason": "A positive PUT acknowledgement confirms A’s write and supports one local Undo. After a lost reply, B independently deleting the same character produces the same delete set without A’s PUT. The code treats that match as confirmation and applies the deletion with A’s tracked Undo origin; Undo before reload can restore B’s character. The test reloads instead. Treat an unattributable deletion as already present: merge as stored history, without creating A’s Undo step. The witness decision permits exactly that interpretation; guaranteeing attribution in both indistinguishable cases would require changing the decision.",
      "sources": [
        "lead-decision-commit-witness.md:11-21",
        "src/adapters/inbound/editor/collaboration/shared-accept.ts:25-40",
        "src/adapters/inbound/editor/collaboration/binding.ts:107-118",
        "tests/shared/documents.browser.ts:379-407"
      ]
    },
    {
      "claimId": "L",
      "disposition": "accept",
      "reason": "Once one echo matches, `held ||= incoming.contains(update)` returns true for every subsequent packet. B can type in another paragraph over a healthy relay while A’s recovery GETs fail; A sees none of it until release. An update inseparable from, or dependent on, the held edit can wait. Preserving Undo does not require withholding a later independently applicable transaction. Test visibility before HTTP recovery, not just eventual convergence.",
      "sources": [
        "src/adapters/inbound/editor/collaboration/manuscript.ts:59-73",
        "src/adapters/inbound/editor/collaboration/room.ts:95-98",
        "src/adapters/inbound/editor/editor-surface.tsx:470-489",
        "SPEC.md:701"
      ]
    },
    {
      "claimId": "R",
      "disposition": "accept",
      "reason": "GET revision r; send staged PUT against r; lose reply. A successful recovery GET returns undecodable Yjs bytes or a different lineage. Both branches return RevisionConflict. With the suggestion still current, saveMerged retries: if its next GET has readable original-lineage history lacking the edit, it submits the staged edit again against the new revision. Success bypasses the outer conflict backup. Make this recovery conflict terminal to publication and preserve the backup/notice; keep retries for a definitive CAS rejection. An HTTP decode failure itself already stays in the read loop.",
      "sources": [
        "src/adapters/inbound/editor/collaboration/shared-accept.ts:21-45",
        "src/application/documents.ts:23-42",
        "src/adapters/inbound/editor/editor-surface.tsx:479-482"
      ]
    },
    {
      "claimId": "M",
      "disposition": "refine",
      "reason": "Raw inequality is not corruption: seeding deliberately preserves legacy Markdown bytes. Compare the stored text parsed/rendered by the editor with the decoded history’s canonical text before merging checkpoints. This detects different content, not unrelated lineages rendering identically. Today a fresh editor binds valid history B without testing stored text A; its next save can overwrite A. The existing backup accepts both original Markdown and opaque bytes. Preserve that exact pair and offer displaced text for copying; if backup fails, stay read-only. No Markdown replay, port change or product decision is needed.",
      "sources": [
        "src/composition/browser.ts:205-219,242-250",
        "src/adapters/inbound/editor/collaboration/manuscript.ts:25-31,44-48",
        "src/adapters/inbound/editor/editor-surface.tsx:248-264,320-325",
        "SPEC.md:701"
      ]
    }
  ],
  "recommendationChanged": {
    "changed": false,
    "reason": "Do not land or hand off to QA-5. PostgreSQL CAS and restart proofs stand; R adds a fourth repair under existing authority."
  },
  "outOfScopeFindings": [
    "Read-only source and evidence review; no scenarios rerun."
  ]
}