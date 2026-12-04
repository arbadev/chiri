{
  "recommendation": "Do not land e009224 or mark QA-5 unblocked. The database and restart proofs pass, but three recovery orders violate the user-facing contract.",
  "evidence": [
    {
      "claim": "Blocker 1 — false refusal. A’s insertion commits at revision n+1; its reply is lost. The first recovery GET returns n+1 with unreadable history. The browser backs it up but passes it through; verification returns RevisionConflict instead of reading again. A sees a conflict, gets no local Undo, and cannot save further typing even if the next GET would be healthy. The test’s PUT never commits and its advanced case explicitly expects this premature exit.",
      "sources": [
        "SPEC.md:719",
        "src/composition/browser.ts:213–220",
        "src/adapters/inbound/editor/collaboration/shared-accept.ts:39–60",
        "src/adapters/inbound/editor/editor-surface.tsx:379–386,396–401",
        "tests/adapters/editor/retract.test.ts:104–117"
      ]
    },
    {
      "claim": "Blocker 2 — independent typing still waits behind an echo. Hold A’s committed Accept reply. B opens the stored passage with its relay disconnected, types in another paragraph, then reconnects. B sends its whole history, including both edits. A withholds the entire packet because it contains the Accept; B’s independent words cannot appear until release. The passing browser case waits for B to save before typing a separate update.",
      "sources": [
        "SPEC.md:719",
        "src/adapters/inbound/editor/collaboration/room.ts:55–61,97",
        "src/adapters/inbound/editor/collaboration/manuscript.ts:66–83",
        "tests/shared/documents.browser.ts:265–274"
      ]
    },
    {
      "claim": "Blocker 3 — returning writer loses recoverable words. Reopen a damaged tab checkpoint whose Markdown includes unsaved words but whose readable sync equals the stored history. The tab reader accepts the string; the editor merges it without comparing its text, declares the draft clean by byte equality, then removes the checkpoint. No backup or copy field retains those words. The fresh-guest regression tests the server pair, not this pair.",
      "sources": [
        "src/adapters/outbound/document/local-storage.ts:155–175",
        "src/adapters/inbound/editor/editor-surface.tsx:251–264,295–301,336",
        "tests/shared/documents.browser.ts:649–665"
      ]
    },
    {
      "claim": "AC1–3,5–6 met on the supported path: atomic parameterized pair write, nondestructive migration, actual concurrent tokens, separate service restarts, opaque port, default gate unchanged. AC4’s stale-write race passes; its recovery claim does not.",
      "sources": [
        "src/adapters/outbound/document/postgres.ts:13–19,47–65",
        "tests/postgres/writers.integration.ts:28–46",
        "tests/shared/documents.browser.ts:580–627",
        "tests/shared/restart.proof.ts:31–76",
        "src/application/ports/document-repository.ts:17–31",
        "report.md:17–18,24–38"
      ]
    },
    {
      "claim": "AC7–10: presence, bounds/redaction, authorized docs and exact-head checks have evidence. Recommendation: repeat the actual caret-position measurement on this SHA; its screenshots are from 9a26283, whereas the current shared test checks labels. Exact-head counts: 1,052 unit, 390 default, 45 targeted, PG20/races2/shared37/restart1; 380+20 repetitions, not new tests. No count drop or gate weakening identified.",
      "sources": [
        "tests/adapters/http/documents.test.ts:38–94",
        "tests/shared/documents.browser.ts:617–626",
        "report.md:19–22,39–66,74–78",
        "validation-e009224.log:1–16",
        "KANBAN.md:936–949"
      ]
    }
  ],
  "assumptions": [
    {
      "assumption": "Clean-tree/current-main landing check and final clean council approval remain unverified, not implied by green tests.",
      "status": "unverified"
    }
  ],
  "risks": [
    "Accepted limits, not blockers: 2 MiB history, session-only Undo, overlapping confirmed deletions, and database-only retry on the next edit (SPEC.md:719–721; report.md:15,82–84)."
  ],
  "confidence": {
    "level": "high",
    "reason": "The cited branches determine the outcomes. Read-only review; no independent browser, Docker, or gate rerun."
  },
  "challengeClaims": [
    "A higher revision alone does not establish whether the submitted edit committed.",
    "A packet containing an echo need not contain only that echo.",
    "Validating the HTTP pair does not validate a tab checkpoint."
  ],
  "ownerDecisions": [],
  "changeMyMind": [
    "Permanent tests for these orders showing confirmation with one Undo and one submission; independent words before acknowledgement; and damaged checkpoint words preserved for copy."
  ]
}