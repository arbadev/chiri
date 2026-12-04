{
  "responses": [
    {
      "claimId": "Q",
      "disposition": "accept",
      "reason": "Blocker. Reload a shared address whose tab checkpoint has the correct ID, revision and unsaved Markdown but `sync: null`, with writes to its session backup key refused. The exact-SHA reproduction observed that the copy field for “My unsaved words.” never appeared. The source explains why: backup throws before `tab.read` returns the draft; `openShared` treats that failure as an absent checkpoint and proceeds to the server. This violates the copy-on-failed-recovery rule. The run did not demonstrate erasure: its later byte-preservation assertions were never reached. Fix only the shared opener’s failure branch: read the same raw key without writing. If non-null, decode the Document independently of sync, verify its ID matches the address, and return the existing read-only RepositoryError sheet with its Markdown; if unattributable, show the unreadable sheet without disclosing text. Only an absent key or inaccessible optional sessionStorage should retain the ordinary online-open fallback. No new port or browser-storage change.",
      "sources": [
        "quota-negative-609e2a4.patch:8-28",
        "quota-negative-609e2a4.log:12-30",
        "src/adapters/outbound/document/local-storage.ts:155-169",
        "src/composition/browser.ts:270-284",
        "src/adapters/inbound/editor/editor-surface.tsx:210-220",
        "SPEC.md:708-710"
      ]
    },
    {
      "claimId": "P",
      "disposition": "refine",
      "reason": "Documentation mismatch, not a second landing blocker. Local plain save can erase sync despite the unqualified sentence, but the browser editor saves through syncStorage. Narrow the sentence to PostgreSQL and the in-memory shared-store contract; keep future local co-editing callers on the history-aware path. No local runtime change is necessary for ENG-10.",
      "sources": [
        "SPEC.md:446",
        "src/adapters/outbound/document/local-storage.ts:179-181",
        "src/adapters/outbound/document/local-storage.ts:193-197",
        "src/adapters/outbound/document/local-storage.ts:340-345",
        "tests/contract/document-repository.ts:194-205"
      ]
    }
  ],
  "recommendationChanged": {
    "changed": true,
    "reason": "Hold 609e2a4 for Q only. Lift the hold when the repaired-head shared-browser regression shows exact unsaved words read-only, no editable manuscript, raw checkpoint byte-identical after attempted typing, and unchanged server Markdown, sync and revision. Add controls: an unattributable non-null record stays untouched with no disclosed words; an absent or inaccessible optional tab store still opens healthy server text. Keep the existing shared/restart proofs and gate green. The prior string-sync/localStorage-denial test exercises a different failure path."
  },
  "outOfScopeFindings": [
    "No independent browser or service rerun; the supplied failing reproduction and source establish the hold."
  ]
}