{
  "recommendation": "Hold DSN-4 for one blocker: “Share this link” can invite someone to edit a different document from the one on screen. The five state presentations, contrast, copy isolation and ordinary join/leave announcements otherwise meet the ticket.",
  "evidence": [
    {
      "claim": "Blocker — while B is open alone, press Forward to C with B’s save refused. The address bar moves to C, but B and its leave question remain. The invitation checks only `at !== null`; `at` is the retained manuscript address, not the current URL. At desktop width it still invites sharing. Following those words could grant edit access to C instead of B. This is a source finding, not a claimed browser reproduction of the invitation.",
      "sources": [
        "/Users/and3/.treehouse/chiri-8e776d/4/chiri/src/adapters/inbound/editor/editor-surface.tsx:575–577,661–683,692–695,775",
        "/Users/and3/.treehouse/chiri-8e776d/4/chiri/e2e/documents.spec.ts:539–575",
        "/Users/and3/.treehouse/chiri-8e776d/4/chiri/e2e/presence.spec.ts:206–216"
      ]
    },
    {
      "claim": "Met in settled states: connected names the other writer or invites when alone on the document link; reconnecting and offline hide old marks and distinguish connection from Saved. Waiting stays read-only without “Keep writing.” A separately started writer sees the shared copy and backup notice only after backup succeeds; refusal leaves their words copyable.",
      "sources": [
        "/Users/and3/.treehouse/chiri-8e776d/4/chiri/e2e/presence.spec.ts:57–73,114–203",
        "/Users/and3/.treehouse/chiri-8e776d/4/chiri/e2e/collaboration.spec.ts:234–258",
        "/Users/and3/.firstmate-projects/8e776d9a503bd6e79c15f04a833fac9f38923fc13bc3990d8569e2592a32477b/data/chiri-dsn-4/captures/3be371b/paper-360-started-separately.png"
      ]
    },
    {
      "claim": "Met: named margin mark, phone initial, non-colour underline, quiet motion, no remote label in selection, clipboard or editor accessibility tree; Ask retains priority. All 348 contrast measurements passed. Journey and walk changed together. Exact-head gate passed (976 unit, 372 browser), including build and secret scan; no additional guardrail issue found.",
      "sources": [
        "/Users/and3/.treehouse/chiri-8e776d/4/chiri/src/design/base.css:63–83",
        "/Users/and3/.treehouse/chiri-8e776d/4/chiri/e2e/presence.spec.ts:74–110,244–352",
        "/Users/and3/.firstmate-projects/8e776d9a503bd6e79c15f04a833fac9f38923fc13bc3990d8569e2592a32477b/data/chiri-dsn-4/logs/painted-contrast-3be371b.log:53–55",
        "/Users/and3/.firstmate-projects/8e776d9a503bd6e79c15f04a833fac9f38923fc13bc3990d8569e2592a32477b/data/chiri-dsn-4/report.md:17–32"
      ]
    }
  ],
  "assumptions": [],
  "risks": [
    "AI-4 still owns passage tracking after remote edits; the caret-boundary tests prove placement, not stale/accept semantics. ENG-10 must revisit the explicit `!shared` presentation guard when enabling PostgreSQL co-editing (/Users/and3/.treehouse/chiri-8e776d/4/chiri/src/adapters/inbound/editor/editor-surface.tsx:533–537). Neither is a DSN-4 blocker.",
    "No tests rerun; Chromium accessibility-tree and live-region evidence is not recorded screen-reader speech."
  ],
  "confidence": {
    "level": "high",
    "reason": "The navigation code explicitly separates the manuscript and location while leaving; the invitation reads only the former."
  },
  "challengeClaims": [
    "The steady-state root guard and its red mutation do not establish that the visible invitation always refers to the document on screen."
  ],
  "ownerDecisions": [],
  "changeMyMind": [
    "Show a connected, alone browser on B going Forward to C with its leave question held: the invitation must disappear while address and manuscript differ and return after Stay restores B’s address. Preserve the existing leave and save behaviour."
  ]
}