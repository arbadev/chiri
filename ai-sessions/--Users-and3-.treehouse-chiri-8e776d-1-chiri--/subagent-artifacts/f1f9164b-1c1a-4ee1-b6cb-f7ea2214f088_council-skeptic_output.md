{
  "responses": [
    {
      "claimId": "U",
      "disposition": "refine",
      "reason": "A successful PUT response acknowledges A’s write. A recovery read containing a pure deletion proves only that the character is gone: B deleting the same character produces the same delete set. Today A holds B’s update, treats the match as confirmation, and applies the deletion with its tracked Undo origin. Undo before reload can resurrect B’s letter. Decision 008 permits “already present”: merge that result without a local Undo step. Only a demand for attribution in both indistinguishable cases would require a new owner decision. The existing test reloads before trying Undo.",
      "sources": [
        "lead-decision-commit-witness.md:17-21",
        "src/adapters/inbound/editor/collaboration/shared-accept.ts:26-28,36-43",
        "src/adapters/inbound/editor/collaboration/binding.ts:63,107-117",
        "tests/shared/documents.browser.ts:365-407"
      ]
    },
    {
      "claimId": "L",
      "disposition": "accept",
      "reason": "After the first matching echo, `held ||= incoming.contains(update)` stays true for every subsequent packet. B can type an independent sentence in another paragraph over a healthy relay and A will not see it until storage checking ends. Deferring an inseparable update that would expose the unconfirmed passage is justified; suppressing later independent transactions is not needed for Undo. Test visibility before releasing the reply, not just eventual convergence.",
      "sources": [
        "src/adapters/inbound/editor/collaboration/manuscript.ts:59-72",
        "src/adapters/inbound/editor/collaboration/room.ts:95-98",
        "tests/shared/documents.browser.ts:263-275",
        "SPEC.md:701,717-719"
      ]
    },
    {
      "claimId": "R",
      "disposition": "accept",
      "reason": "Reachable with the suggestion still pending: drop the first PUT; let the first recovery GET return schema-valid base64 `AAAA` (or foreign lineage); let the next GET return the original readable history. Recovery throws RevisionConflict, saveMerged retries the whole attempt, and differing staged bytes cause another proposal PUT. Separate post-submission recovery from retryable pre-submission conflicts locally. Preserve incompatible records for backup and continue checking an unresolved outcome; never re-enter publication. No port or domain change is required.",
      "sources": [
        "src/adapters/inbound/editor/collaboration/shared-accept.ts:21-43",
        "src/application/documents.ts:23-42",
        "src/adapters/inbound/editor/editor-surface.tsx:479-483",
        "tests/shared/documents.browser.ts:619-634"
      ]
    },
    {
      "claimId": "M",
      "disposition": "accept",
      "reason": "On a fresh open, readable history B binds without checking stored Markdown A. The editor calls B saved; typing then guardedly writes B plus the edit over A without backing up A. CAS detects concurrent writes, not disagreement within the row. Pin it with two semantically distinct plain sentences, an empty relay, one keystroke, then inspect the stored pair and backup. Add a control where legacy Markdown differs only in spelling but parses identically; byte inequality alone is not corruption.",
      "sources": [
        "src/adapters/inbound/editor/editor-surface.tsx:248-264,320-325,399-406",
        "src/composition/browser.ts:213-219,233-249",
        "SPEC.md:698-701"
      ]
    }
  ],
  "recommendationChanged": {
    "changed": false,
    "reason": "Do not land. PostgreSQL atomicity and restart proof stand. M adds another loss path; the existing decisions authorize repair of all four."
  },
  "outOfScopeFindings": [
    "Read-only source and test review; no new browser or database run."
  ]
}