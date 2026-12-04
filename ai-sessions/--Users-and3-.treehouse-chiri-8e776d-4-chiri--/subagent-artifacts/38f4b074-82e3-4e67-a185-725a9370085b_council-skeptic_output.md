{
  "recommendation": "Hold 3be371b4 for one blocker: the invitation can tell a writer to share the wrong document. The five connection states themselves meet the presentation contract.",
  "evidence": [
    {
      "claim": "AC2 partially met. Solo/joined names and ordinary root suppression work. But “Share this link” tests only `at !== null`; `at` is the displayed document’s address, not necessarily the address bar’s. Forward can put C’s URL above B’s still-visible manuscript while B saves. A leave question can prolong that mismatch. Sharing as instructed can give someone C’s editable link instead of B’s. The existing navigation test proves the mismatch; neither it nor the stable-root test asserts invitation suppression there.",
      "sources": [
        "/Users/and3/.treehouse/chiri-8e776d/4/chiri/src/adapters/inbound/editor/editor-surface.tsx:573–578,692–695,774–776",
        "/Users/and3/.treehouse/chiri-8e776d/4/chiri/e2e/documents.spec.ts:413–425,539–575",
        "/Users/and3/.treehouse/chiri-8e776d/4/chiri/e2e/presence.spec.ts:206–217"
      ]
    },
    {
      "claim": "AC3 met. Connected names the peer; reconnecting and offline retain typing, hide stale marks and catch up independently of Saved. Waiting stays read-only after a drop. Separately started copies switch only after backup; refusal keeps the words copyable without “Keep writing.”",
      "sources": [
        "/Users/and3/.treehouse/chiri-8e776d/4/chiri/e2e/presence.spec.ts:57–82,114–203",
        "/Users/and3/.treehouse/chiri-8e776d/4/chiri/e2e/collaboration.spec.ts:234–260"
      ]
    },
    {
      "claim": "AC1, 4–7 met for the specified scenes: token marks, names/initials, no movement, plaintext/HTML clipboard and editor accessibility-tree exclusion, polite status sequences, Ask priority and passage-edge geometry. Six looks × two widths; 84 state and 12 Ask captures, 348 contrast measurements, zero below floor. The disconnected local-selection fix has red-before/green-after evidence.",
      "sources": [
        "/Users/and3/.treehouse/chiri-8e776d/4/chiri/e2e/presence.spec.ts:76–110,219–351",
        "/Users/and3/.firstmate-projects/8e776d9a503bd6e79c15f04a833fac9f38923fc13bc3990d8569e2592a32477b/data/chiri-dsn-4/logs/capture-3be371b.log:1–3",
        "/Users/and3/.firstmate-projects/8e776d9a503bd6e79c15f04a833fac9f38923fc13bc3990d8569e2592a32477b/data/chiri-dsn-4/team-review-round3-3be371b.md:3–7"
      ]
    },
    {
      "claim": "AC8–9 met. Stage 14 pairs the journey with the browser walk. Unit 971→976; browser 361→372; build and secret scan passed. No evidence of a weakened gate, changed port or new key exposure. The four red mutations test their named guards, not address identity across navigation.",
      "sources": [
        "/Users/and3/.treehouse/chiri-8e776d/4/chiri/docs/user-journey.md:171–176",
        "/Users/and3/.treehouse/chiri-8e776d/4/chiri/e2e/user-journey.spec.ts:1776–1848",
        "/Users/and3/.firstmate-projects/8e776d9a503bd6e79c15f04a833fac9f38923fc13bc3990d8569e2592a32477b/data/chiri-dsn-4/report.md:23–42"
      ]
    }
  ],
  "assumptions": [],
  "risks": [
    "AI-4 still owns staleness under actual remote edits; caret geometry is not that proof. ENG-10 must revisit the explicit `!shared` presentation guard as well as composition when enabling PostgreSQL co-editing: /Users/and3/.treehouse/chiri-8e776d/4/chiri/src/adapters/inbound/editor/editor-surface.tsx:532–537 and /Users/and3/.treehouse/chiri-8e776d/4/chiri/src/composition/browser.ts:223–232.",
    "No tests rerun or installed screen reader exercised; the wrong-link finding follows from the render predicate and existing browser assertions, not a new recording."
  ],
  "confidence": {
    "level": "high",
    "reason": "The displayed-address/location split is intentional, browser-tested navigation behavior. The invitation never compares the two."
  },
  "challengeClaims": [
    "A green root-address mutation does not prove that the link belongs to the manuscript on screen."
  ],
  "ownerDecisions": [],
  "changeMyMind": [
    "Show invitation absent while B remains visible at C’s URL during a held save and failed-save question, and restored when an alone writer is again at the displayed document’s own address."
  ]
}