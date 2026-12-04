{
  "recommendation": "Approve bbc460977e7e4fad622bb45645211ade168e448c for landing review. ENG-H14 criteria 1–8 are met; no engineering blocker or guardrail violation found. That is not a claim that the council and clean-copy landing checks are complete.",
  "evidence": [
    {
      "claim": "AC1: Both clean repeats failed at the first caret assertion (:48), not :53. The separate light trace reproduced the second failure: native 7→1, then ProseMirror restored 7 without a transaction. The peer trace shows a different loss: cursor redraw restored 17→1 at +13 ms, before the received document transaction at +41 ms.",
      "sources": [
        "baseline.log:30–129",
        "evidence/collab32-repeat20-on-c2f0381.log:46–102",
        "light-digest.txt:2–11",
        "pending-probe.log:6–20"
      ]
    },
    {
      "claim": "AC2,6: The binding adopts differing, focused, non-composing text endpoints before a received edit or in the peer cursor redraw itself. Settled selections retain library mapping; ordinary save acknowledgements have a distinct origin. No new port, dependency, timer, retry or typed failure path. Official references and pinned sources are listed.",
      "sources": [
        "src/adapters/inbound/editor/collaboration/binding.ts:21–40,80–100",
        "src/adapters/inbound/editor/collaboration/manuscript.ts:53–64",
        "report.md:16–23"
      ]
    },
    {
      "claim": "AC3–5,7: Edit-only and presence-only each misplaced the next key in both copies on all three red runs. Final tests assert its destination and separately cover immediate click/type and solo save. Concurrent real keys, both caret checks and exactly-once convergence remain; the clock advances rather than sleeping. Original 100/100 on two workers; collaboration/presence 45/45. SPEC records both the rule and its limit.",
      "sources": [
        "red-isolated.log:14–17,43–46,74–77,103–106,173–176,203–206",
        "e2e/collaboration.spec.ts:32–73,358–432",
        "rebased100.log:2,104",
        "rebased-collab-presence.log:49",
        "SPEC.md:696–697"
      ]
    },
    {
      "claim": "AC8: Exact-head loaded-host gate exited 0: 1017/1017 units, 390/390 Chromium, zero scan hits, successful build. Reported base counts (1017/385) are inferred, not a separately run base gate.",
      "sources": [
        "rebased-gate/head:1",
        "rebased-gate/exit:1",
        "rebased-gate/check.log:21–22",
        "rebased-gate/e2e.log:468",
        "rebased-gate/scan.log:5",
        "rebased-gate/build.log:9–18",
        "report.md:16"
      ]
    }
  ],
  "assumptions": [
    {
      "assumption": "Current-main alignment and clean-tree status at landing remain to be checked; the supplied gate identifies HEAD, not worktree cleanliness.",
      "status": "unverified"
    }
  ],
  "risks": [
    "Demonstrated, intentionally retained: a jump to document start within 200 ms of focus can be undone; the next key then lands at the previous caret (e2e/collaboration.spec.ts:358–368).",
    "Upgrade watch, not a demonstrated regression: Yjs emits beforeAllTransactions first; the selection-only dispatch refreshes the relative capture before integration. Keep both forced-order tests when changing the binding (node_modules/yjs/src/utils/Transaction.js:424–432; node_modules/@tiptap/y-tiptap/src/lib/utils/binding/ProsemirrorBinding.ts:445–453)."
  ],
  "confidence": {
    "level": "high",
    "reason": "Independent red outcomes, transaction traces and exact-head gate agree. Read-only review; no rerun."
  },
  "challengeClaims": [],
  "ownerDecisions": [
    "Complete the council memo and clean-copy landing check before merge (KANBAN.md:60–68,84–95; report.md:20–22)."
  ],
  "changeMyMind": [
    "A forced wrong-place key on this head for either isolated peer path would reopen AC2–3."
  ]
}