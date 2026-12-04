{
  "recommendation": "Hold 7460619. The storage and restart proofs pass, but criterion 4 fails when shared recovery starts at the wordmark (`/`) rather than a document link. Fix the address guard and add a shared-browser regression before landing.",
  "evidence": [
    {
      "claim": "Blocker — reopen `/` with the last shared document’s history unreadable and no tab draft. The waiting view replaces `/` with `/d/<id>` before listening. Its recovery callback still requires `here() === at`, where `at` is null. It therefore destroys the recovery copy before adoption can back up the damaged server record. The room treats that return as success and ignores further events. The user remains on the waiting sheet until another navigation or reload. The passing corruption test starts directly at `/d/<id>`, bypassing the failure.",
      "sources": [
        "src/adapters/inbound/editor/editor-surface.tsx:176-201,236-248,717-722",
        "src/adapters/inbound/editor/collaboration/room.ts:40-53,86-88",
        "src/composition/browser.ts:202-208,221-230",
        "tests/shared/documents.browser.ts:458-472"
      ]
    },
    {
      "claim": "Criteria 1, 5 and 8 met: nullable startup migration, one parameterized revision-guarded write, and one repository port carrying opaque history. Reusable tests cover seeding, races, stale writes and missing IDs. The HTTP boundary validates IDs and byte limits and returns error tags rather than document text or credentials.",
      "sources": [
        "src/adapters/outbound/document/postgres.ts:13-20,43-65",
        "src/application/ports/document-repository.ts:17-31",
        "tests/contract/document-repository.ts:145-206",
        "src/adapters/inbound/http/body.ts:4-21",
        "src/adapters/inbound/http/document-contract.ts:5-15",
        "src/adapters/inbound/http/documents.ts:10-24,39-44"
      ]
    },
    {
      "claim": "Criteria 2, 3 and normal-path 7 met: isolated writers converge once per token and see named carets. Independent app and DB restarts preserve lineage, advance revision after new edits, and survive a cold open. The failure above qualifies the shared connection-state claim during recovery.",
      "sources": [
        "tests/shared/documents.browser.ts:416-455",
        "tests/shared/restart.proof.ts:30-70",
        "tests/shared/history.ts:5-11"
      ]
    },
    {
      "claim": "Criteria 6, 9 and 10 supported: default gate unchanged; authorized documentation and dismissal changes; 985→1013 unit, 361→361 browser, 20 PG, 2 race, 28 shared and one restart proof. No count drop, dependency addition or gate weakening found. Library lookups and altered shared expectations are documented.",
      "sources": [
        "check-7460619.log:22-23",
        "e2e-w4-7460619.log:66",
        "validation-7460619.log:1-12",
        "report.md:46-96,99-115",
        "README.md:26",
        "SPEC.md:694-697,712",
        "src/adapters/inbound/editor/suggestion/flow.ts:187-201"
      ]
    }
  ],
  "assumptions": [],
  "risks": [
    "QA-5 should exercise both entry routes. Preserve the abandoned-address protection; simply removing the guard risks a late response taking over another document (tests/shared/documents.browser.ts:389-414).",
    "Accepted limits, not blockers: oversized histories cannot save; backups are browser-local; AI-4 owns passage mapping after a compensating edit (report.md:123-127)."
  ],
  "confidence": {
    "level": "high",
    "reason": "The URL replacement precedes listener registration synchronously; the room’s early return and latched replacement flag explain the symptom without timing assumptions."
  },
  "challengeClaims": [
    "The direct-link recovery proof does not establish backup or recovery from `/`."
  ],
  "ownerDecisions": [
    "005 is satisfied, not a waiver for this blocker: identical replacement and event ordering give exactly `My oldX words.` on both writers and stored history for withdrawal and ordinary Undo (tests/adapters/editor/retract.test.ts:111-133; SPEC.md:712)."
  ],
  "changeMyMind": [
    "Show a shared test starting at `/` with a remembered damaged record, asserting backup bytes, recovered text and connected/editable state without reload. Read-only review; no commands rerun."
  ]
}