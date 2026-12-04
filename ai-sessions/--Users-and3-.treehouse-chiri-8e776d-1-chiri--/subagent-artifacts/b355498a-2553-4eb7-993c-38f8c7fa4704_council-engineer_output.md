{
  "recommendation": "Hold e009224. The PostgreSQL storage and restart criteria are met, and the exact-head checks are green. Two event orders still violate the shared Accept contract. QA-5 should not treat ENG-10 as a verified prerequisite yet.",
  "evidence": [
    {
      "claim": "Blocker 1 — a committed edit can be reported as a conflict. A submits an insertion; PostgreSQL commits revision N+1, but the reply is lost. The next GET returns N+1 with valid base64 but unreadable history. The browser backs up that pair and passes it to verification. Parsing fails; the revision difference alone then returns RevisionConflict. Checking stops, the editor shows conflict, and A never receives the confirmed insertion as its own undoable change—even if the next GET would be healthy. The regression test never commits the first PUT and explicitly expects the premature conflict.",
      "sources": [
        "SPEC.md:719",
        "src/composition/browser.ts:214-220",
        "src/adapters/inbound/editor/collaboration/shared-accept.ts:37-62",
        "src/adapters/inbound/editor/editor-surface.tsx:378-387",
        "tests/adapters/editor/retract.test.ts:104-116"
      ]
    },
    {
      "claim": "Blocker 2 — unrelated peer typing is hidden when it shares a packet with the echo. A's replacement commits but its reply and recovery reads are unavailable. B learns the stored replacement, types in another paragraph while disconnected from the relay, then rejoins. B sends its whole history: replacement plus independent words. A detects the replacement and withholds the entire packet until storage answers. B's words therefore stay invisible for the duration of the outage. The passing browser case waits for B to save, then types a separate sentence; it does not exercise a combined packet.",
      "sources": [
        "SPEC.md:719",
        "src/adapters/inbound/editor/collaboration/room.ts:54-62,93-98",
        "src/adapters/inbound/editor/collaboration/manuscript.ts:66-83",
        "src/adapters/inbound/editor/editor-surface.tsx:470-488",
        "tests/shared/documents.browser.ts:263-275"
      ]
    },
    {
      "claim": "Met: nullable migration, atomic parameterized revision check, unchanged first-seed timestamp, text-only overwrite refusal, bounded HTTP record schema and typed errors. The authorized repository extension keeps history opaque; adapter selection stays in composition. No new dependency, relay protocol, domain state or default-gate change found. Version-specific documentation and prior assertion replacements are accounted for.",
      "sources": [
        "src/adapters/outbound/document/postgres.ts:13-33,43-65",
        "src/adapters/inbound/http/document-contract.ts:5-21",
        "src/adapters/inbound/http/documents.ts:28-45",
        "src/application/ports/document-repository.ts",
        "src/composition/browser.ts:287-298",
        "report.md:17-37,60-66"
      ]
    },
    {
      "claim": "Met: live two-context typing, convergence before reload, presence, independent app/database restarts and empty-relay recovery. Exact-head receipts: 1,052 unit, 390 default browser, 45 integration, 20 PostgreSQL, two races, 37 shared, one restart; 380 shared and 20 restart repetitions separately. Scan, build and teardown exited zero.",
      "sources": [
        "tests/shared/documents.browser.ts:580-648",
        "tests/shared/restart.proof.ts:32-77",
        "report.md:19-22,41-56",
        "validation-e009224.log:1-16"
      ]
    }
  ],
  "assumptions": [
    {
      "assumption": "Gate results are supplied exact-head evidence, not independent reruns; the two blocker traces are source-derived.",
      "status": "verified"
    }
  ],
  "risks": [
    "A fresh tab may show the committed passage while A reports conflict. A reconnecting peer's independent edits may look lost until the store answers.",
    "Not blockers: session Undo resets on reload; an unattributable deletion earns no Undo; the documented overlapping-delete Undo limit and 2 MiB history ceiling remain (SPEC.md:719-721)."
  ],
  "confidence": {
    "level": "high",
    "reason": "Both failures follow explicit branches; neither depends on a timing threshold or an assumption about SQL atomicity."
  },
  "challengeClaims": [],
  "ownerDecisions": [],
  "changeMyMind": [
    "After a lost committed PUT, serve one unreadable advanced row then healthy history: require one proposal PUT, eventual confirmation and one local Undo.",
    "Deliver the echo and unrelated peer words together while recovery is blocked: require those words visible before confirmation, the passage still private, and Undo to preserve the peer's words."
  ]
}