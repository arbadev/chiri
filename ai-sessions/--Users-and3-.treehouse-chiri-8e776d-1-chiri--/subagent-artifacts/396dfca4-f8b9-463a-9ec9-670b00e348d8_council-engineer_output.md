{
  "responses": [
    {
      "claimId": "A",
      "disposition": "accept",
      "reason": "Blocker. A’s insertion commits at r+1; its PUT reply is lost. The next GET returns r+1 with unreadable history. The shared reader backs it up but returns the pair. Verification treats decode failure as a lineage conflict, stops before the next healthy GET, and never confirms A’s insertion. A backup preserves evidence; it does not establish refusal. Smallest rule: on unreadable history keep checking without publishing or fencing. On a healthy same-lineage read, confirm if the steps are present; if absent at an advanced revision, the old CAS cannot win; at the original revision, fence only with the unchanged valid pair. A readable different lineage at an advanced revision establishes an incompatible current document: surface conflict without replay or local Undo, not a claim that the original PUT never committed. Test committed-then-damaged-then-healthy, asserting one proposal PUT and one local Undo; the existing test never commits that PUT.",
      "sources": [
        "SPEC.md:719",
        "src/composition/browser.ts:213-220",
        "src/adapters/inbound/editor/collaboration/shared-accept.ts:32-62",
        "src/adapters/inbound/editor/editor-surface.tsx:378-387",
        "tests/adapters/editor/retract.test.ts:104-116"
      ]
    },
    {
      "claimId": "B",
      "disposition": "owner-decision",
      "reason": "The delay is real; a safe general packet split is not established. B reconnects with one full-state update containing the stored replacement and B’s unrelated word. A withholds the whole packet. A later independent packet is assessed separately—the existing browser test proves that narrower case. In installed Yjs, diffUpdate filters structures using client clocks but copies the entire delete set. Applying that delta could delete the original passage in A’s live view and checkpoint before confirmation. A merged delete set does not identify who deleted a letter. Do not promise subtraction, replay Markdown, or add a marker. Seek explicit approval to delay edits carried only in a mixed reconnect snapshot until confirmation, while continuing to deliver independent packets. Without that qualification SPEC still promises the word will arrive.",
      "sources": [
        "SPEC.md:719",
        "src/adapters/inbound/editor/collaboration/room.ts:55-61,97",
        "src/adapters/inbound/editor/collaboration/manuscript.ts:66-83",
        "node_modules/yjs/src/utils/updates.js:455-457,467-507",
        "tests/shared/documents.browser.ts:263-275"
      ]
    },
    {
      "claimId": "C",
      "disposition": "accept",
      "reason": "Blocker. On shared reopen, a checkpoint with Markdown containing an unsaved word and valid sync bytes identical to the server passes structural decoding and same-lineage merge. No backup or copy field is produced. Equal bytes make `unsaved` null; the bound editor renders the server history, then `stash(null)` removes the checkpoint. The word’s only copy is gone. In shared recovery only, compare the draft’s own decoded history with its own Markdown before merging, using existing `matchesMarkdown` so equivalent legacy spelling passes. On mismatch, use the existing exact-pair backup and copy field; if backup fails, keep the checkpoint and stop. This needs no browser-storage change. The existing draft test supplies no history at all.",
      "sources": [
        "src/composition/browser.ts:270-281",
        "src/adapters/outbound/document/local-storage.ts:155-175",
        "src/adapters/inbound/editor/collaboration/manuscript.ts:48-64",
        "src/adapters/inbound/editor/editor-surface.tsx:250-264,295-301,327-336",
        "tests/shared/documents.browser.ts:141-159"
      ]
    }
  ],
  "recommendationChanged": {
    "changed": false,
    "reason": "Hold ENG-10; QA-5 cannot rely on lossless shared recovery. A and C independently block landing. B is narrowed from a required implementation fix to an explicit product-limit decision. The green exact-head checks remain valid for the cases exercised."
  },
  "outOfScopeFindings": [
    "Source review only; no independent runtime reproduction or gate rerun."
  ]
}