{
  "responses": [
    {
      "claimId": "A",
      "disposition": "accept",
      "reason": "Blocker. A’s insertion commits at r+1, the reply is lost, and the first GET at r+1 has unreadable bytes. Backing them up protects the record; it says nothing about whether A’s PUT won. Line 52 nevertheless returns conflict before the healthy GET. The test never commits A’s PUT. Smallest rule: unreadable pair → keep checking; never republish. A readable different lineage at an advanced revision is a real current conflict: preserve the draft, do not apply or claim Undo, and do not claim the PUT never committed. For a valid same-lineage row, containment confirms the effect; a higher revision lacking the insertion rules it out in that history. At the original revision only a winning CAS of the unchanged row fences the missing PUT.",
      "sources": [
        "SPEC.md:719",
        "src/composition/browser.ts:213–220",
        "src/adapters/inbound/editor/collaboration/shared-accept.ts:39–62",
        "src/adapters/inbound/editor/editor-surface.tsx:379–386",
        "tests/adapters/editor/retract.test.ts:104–117"
      ]
    },
    {
      "claimId": "B",
      "disposition": "refine",
      "reason": "Blocker for the specified independent paragraph edit, not a demand to split every packet. B reconnects with both changes; A withholds the whole snapshot. The passing test sends the independent sentence separately. A state-vector diff is unsafe: it copies the whole delete set. But the packet boundary is not a causal boundary. On a private fork already containing A’s staged edit, apply B’s snapshot and capture the emitted transaction update. Yjs emits newly integrated structs and newly effected deletions, skipping already-deleted items. B’s independent paragraph change can therefore be delivered without applying A’s staged bytes to the live document. For mixed dependencies, use a disposable pre-Accept fork to capture only what actually integrates; retain the original packet for resolution, never checkpoint either probe. Require a replacement-with-deletion test checking both live text and checkpoint before acknowledgement. This is a source-supported repair path, not a tested fix. A narrow delay for genuinely dependent operations is distinct from exempting every reconnect snapshot.",
      "sources": [
        "src/adapters/inbound/editor/collaboration/room.ts:55–61,97",
        "src/adapters/inbound/editor/collaboration/manuscript.ts:66–83,95–106",
        "tests/shared/documents.browser.ts:265–274",
        "node_modules/yjs/src/utils/updates.js:467–507",
        "node_modules/yjs/src/utils/Transaction.js:130–137,366–371",
        "node_modules/yjs/src/utils/DeleteSet.js:300–315",
        "node_modules/yjs/src/utils/encoding.js:368,395–416"
      ]
    },
    {
      "claimId": "C",
      "disposition": "accept",
      "reason": "Blocker. Reopen with a valid checkpoint document containing an unsaved word and sync identical to the server’s older bytes. Structural decode accepts both; merge succeeds, so backup/copy is skipped. Byte equality marks the draft clean; stash(null) removes its only raw text. In shared mode only, compare the checkpoint’s own decoded history with its own Markdown before merging. Reuse matchesMarkdown so equivalent legacy spelling passes. On disagreement, back up the exact pair and offer the raw words to copy; if backup fails, retain the checkpoint and stop. No local-browser behavior or port change is necessary.",
      "sources": [
        "src/adapters/outbound/document/local-storage.ts:155–175",
        "src/composition/browser.ts:203–220,269–281",
        "src/adapters/inbound/editor/editor-surface.tsx:250–264,295–301,329–336",
        "src/adapters/inbound/editor/collaboration/manuscript.ts:59–65",
        "tests/shared/documents.browser.ts:649–665",
        "KANBAN.md:939–942"
      ]
    }
  ],
  "recommendationChanged": {
    "changed": false,
    "reason": "Do not land or hand off to QA-5. The green gate stands; it does not exercise these three orders. B’s repair rationale is narrower, not its user impact."
  },
  "outOfScopeFindings": [
    "Pass two was source inspection only; no independent runtime reproduction or gate rerun."
  ]
}