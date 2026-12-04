{
  "responses": [
    {
      "claimId": "R",
      "disposition": "accept",
      "reason": "Blocker. For a remembered unreadable history with no tab draft, `/` calls onOpened before listen. Canonicalization replaces the URL synchronously but preserves the React key. Changing `at` alone does not recreate Tiptap: its only dependency is `binding`, still null. The existing listener captured `at=null`; once `here()` returns the ID, `active()` is false. Its callback destroys the candidate and returns before adoption backs up the server record. `joinRoom` treats that return as success, leaves `replacing=true`, and ignores further events. The writer remains on the waiting sheet; reloading the canonical link can recover. The direct-link test starts with matching addresses.",
      "sources": [
        "src/composition/browser.ts:196–199,219–230,255–269",
        "src/adapters/inbound/editor/editor-surface.tsx:102–111,176–179,192–215,236–248,717–722,764–765",
        "node_modules/@tiptap/react/src/useEditor.ts:254–268",
        "src/adapters/inbound/editor/collaboration/room.ts:40–53,85–97",
        "tests/shared/documents.browser.ts:458–472"
      ]
    },
    {
      "claimId": "E-live",
      "disposition": "accept",
      "reason": "Blocker stands. A successful PUT is a positive witness, but is not required: the watcher also accepts an incoming deletion set covering the staged deletion. A peer independently deleting the same original characters supplies that evidence without A’s PUT landing. After Reject, confirmation publishes the inverse before integrating the peer’s deletion. The revision fence cannot undo that false confirmation.",
      "sources": [
        "src/adapters/inbound/editor/collaboration/manuscript.ts:54–58,74–102,108–125",
        "src/adapters/inbound/editor/editor-surface.tsx:430–457",
        "node_modules/yjs/src/utils/Snapshot.js:218–236",
        "node_modules/@tiptap/y-tiptap/src/lib/utils/reconciliation/updateYText.ts:15–18"
      ]
    },
    {
      "claimId": "E-reload",
      "disposition": "accept",
      "reason": "Separate blocker. Reject writes a checkpoint already containing the inverse, without a positive witness. Reload merges it by lineage, not by PUT outcome. A peer’s deletion of an original character cannot delete the restored character’s new identity. Neither never-committed case falls under 005; its permanent comparison starts with committed steps.",
      "sources": [
        "src/adapters/inbound/editor/editor-surface.tsx:219–234,297–305,445–453",
        "src/adapters/inbound/editor/collaboration/manuscript.ts:48–71",
        "tests/adapters/editor/retract.test.ts:111–134",
        "council-brief-7460619.md:20"
      ]
    },
    {
      "claimId": "E-remedy",
      "disposition": "refine",
      "reason": "A unique Yjs marker staged only with the submitted write could distinguish its commit without changing SQL, HTTP or relay formats. Keep live history, pending steps and withdrawal intent separate in the private tab checkpoint; on recovery, confirm by marker or win a revision fence before ruling out a delayed PUT. This is a checkpoint extension, not a new shared-history design. Preserve old checkpoint decoding, one-step Undo and history-size limits; never relay speculative steps or their inverse.",
      "sources": [
        "src/adapters/inbound/editor/collaboration/manuscript.ts:108–143",
        "src/adapters/outbound/document/local-storage.ts:155–177",
        "src/adapters/inbound/http/document-contract.ts:8–15",
        "SPEC.md:712"
      ]
    }
  ],
  "recommendationChanged": {
    "changed": false,
    "reason": "Do not land. Storage and restart evidence stands; the root recovery failure adds an independent blocker."
  },
  "outOfScopeFindings": [
    "Static cross-exam only; no services or tests run. The proposed remedy is not verified."
  ]
}