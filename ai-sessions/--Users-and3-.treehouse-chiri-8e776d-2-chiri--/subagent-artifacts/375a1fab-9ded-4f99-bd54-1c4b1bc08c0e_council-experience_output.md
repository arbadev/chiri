{
  "recommendation": "Approve ca03dc30a39a21fce1b7989e85fee0c0668cb442 from the experience lens. All seven ENG-H13 acceptance criteria have evidence; no product or scope blocker found. Complete the council memo and clean-copy landing check before merge.",
  "evidence": [
    {
      "claim": "AC1/5 met. At both widths and in both directions, quiet arrival preserves the writer’s line, focus and exact caret. One named Show change is reachable with real Tab/Enter or a coordinate click. The first changed line is readable by the first frame on a still page and after settling on a gliding page. Scrolling past without clicking also retires Show. Revealing does not accept.",
      "sources": [
        "e2e/editor-polish.spec.ts:685–843",
        "logs/wheel-gesture-probe.log:7–19",
        "logs/review-green.log:12–31",
        "logs/visual-proof.log:1–2"
      ]
    },
    {
      "claim": "The control uses existing tokens. Desktop shows one floating action; the narrow dock keeps Show with the decisions. After reveal, deletion has a strike, insertion an underline, and the reason stays outside the prose. Quiet arrival retains its polite announcement.",
      "sources": [
        "src/adapters/inbound/editor/editor-surface.module.css:145–151",
        "src/adapters/inbound/editor/editor-surface.tsx:408–411",
        "captures/1280-light-show.png",
        "captures/360-dark-show.png",
        "captures/360-dark-revealed.png"
      ]
    },
    {
      "claim": "AC2/5 met. Stay has visible initial focus. Both modifiers’ K/Enter/O chords leave the question and proposal alone. Both Tab directions wrap. Esc, Enter and Space keep the draft and return its caret; held Enter adds no paragraph. Only explicit Leave discards and focuses the destination.",
      "sources": [
        "captures/360-dark-stay.png",
        "e2e/document-menu.spec.ts:225–286",
        "logs/review-green.log:14"
      ]
    },
    {
      "claim": "AC3/4 met. Browser and shared refusals distinguish a clean copy from an unsaved draft; retyping a recovered draft to the committed text changes the warning without a write. The two approved wording assertions retain proposal, manuscript and winning-revision checks. No save/Accept ordering or S3 keyboard logic changed.",
      "sources": [
        "e2e/save-states.spec.ts:158–179,336",
        "tests/shared/documents.browser.ts:28–41,80–90",
        "council-ca03dc3.diff:334–376,491–600,758–771",
        "logs/gate-final.log:60–88"
      ]
    },
    {
      "claim": "AC6/7 and scope met. SPEC, journey and executable walk changed together; the relevant stages passed. Units stayed 937; Chromium rose 316→331; both secret scans passed; isolated shared suite passed 17 with cleanup. Diff adds no provider, port, dependency, gate or unrelated UI changes.",
      "sources": [
        "council-ca03dc3.diff:1–105,377–460",
        "logs/baseline.log:26,356–363",
        "logs/gate-final.log:1,27,331–379",
        "logs/shared-reviewed.log:145–159"
      ]
    }
  ],
  "assumptions": [
    {
      "assumption": "The two-pass memo and clean-copy landing verification are complete.",
      "status": "unverified"
    }
  ],
  "risks": [
    "Nonblocking wording friction: the clean notice says “Reopen”; the walk proves browser reload. Switching away through the app still raises the unsaved-draft question on any conflict, even a clean one. Keep this distinction in the next recovery-copy review; do not change save logic here (src/adapters/inbound/editor/editor-surface.tsx:278,365–370,448–450; e2e/user-journey.spec.ts:1060–1073)."
  ],
  "confidence": {
    "level": "high",
    "reason": "The screenshots, event ordering, focus and geometry assertions corroborate the recorded Chromium results. No independent runtime or assistive-technology session was run."
  },
  "challengeClaims": [
    "The proof is not cross-engine: without document scrollend the approved instant fallback can still be displaced by wheel momentum (src/adapters/inbound/editor/suggestion/controls.tsx:110–123)."
  ],
  "ownerDecisions": [],
  "changeMyMind": [
    "A supported-engine trace showing a missing or duplicate Show, a settled line behind the masthead, or a chord escaping Stay would reopen the recommendation."
  ]
}