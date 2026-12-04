{
  "recommendation": "Hold ca03dc30a39a21fce1b7989e85fee0c0668cb442. AC1 has one reproducible exception: when a manuscript edit brings the first changed line into view without scrolling, Show change stays until clicked. AC2–7 are supported; no save-order, typed-failure or architectural blocker found.",
  "evidence": [
    {
      "claim": "Blocker — the existing browser test removes intervening paragraphs, verifies the first changed line is readable at scrollY=0, then successfully clicks Show. The final gate passes that test. The visibility check listens for scroll, scrollend and resize, not manuscript edits; the row observer only changes placement. This contradicts the one-shot retirement rule, independently of wheel timing.",
      "sources": [
        "KANBAN.md:779–785",
        "SPEC.md:145",
        "e2e/editor-polish.spec.ts:931–954",
        "src/adapters/inbound/editor/suggestion/controls.tsx:246–275",
        "logs/gate-final.log:328"
      ]
    },
    {
      "claim": "The rest of AC1 and AC5 is convincing: both widths and directions preserve the writer’s line and caret. Coordinate clicks and keyboard activation reveal the first changed line; still clicks reveal by the first frame and trusted clicks during movement wait for scrollend. Scrolling through without activating also retires Show.",
      "sources": [
        "e2e/editor-polish.spec.ts:711–843",
        "logs/wheel-gesture-probe.log:8–17",
        "logs/visual-proof.log:1–4"
      ]
    },
    {
      "claim": "AC2 met. Capture at the window consumes the specified chords before document shortcuts. Real keys from focused Stay prove cycling, Stay by Esc/Enter/Space, preserved caret and draft, and discard only after explicit Leave.",
      "sources": [
        "src/adapters/inbound/editor/editor-surface.tsx:121–143",
        "e2e/document-menu.spec.ts:225–284"
      ]
    },
    {
      "claim": "AC3–4 met. Conflict wording compares live Markdown to the appropriate baseline, including recovered drafts; refused writes still follow the existing path. Both stores distinguish clean from dirty; the only refused-Accept expectation changes are the two authorized copy keys. No port, layer import, provider, dependency, or gate configuration changed.",
      "sources": [
        "src/adapters/inbound/editor/editor-surface.tsx:231–265",
        "e2e/save-states.spec.ts:158–179,333–342",
        "tests/shared/documents.browser.ts:33–40,80–90",
        "council-ca03dc3.diff:1–769"
      ]
    },
    {
      "claim": "AC6–7 met: SPEC, journey and walk changed together; gate passed, 937→937 unit and 316→331 Chromium, zero scan hits, isolated shared suite 17/17 and cleaned up. Documentation lists official references and pinned declarations after Context7 quota exhaustion; team review completed.",
      "sources": [
        "council-ca03dc3.diff:20–104,377–459",
        "logs/baseline.log:25–26,356–363",
        "logs/gate-final.log:1,26–27,372–379",
        "logs/shared-reviewed.log:145–159",
        "report.md:27–43"
      ]
    }
  ],
  "assumptions": [
    {
      "assumption": "Final clean-copy landing check and completed council memo are not established by this pre-landing packet.",
      "status": "unverified"
    }
  ],
  "risks": [
    "The next editor-layout or co-editing change can move a passage without a viewport event and inherit the same stale control. No evidence of lost text.",
    "No independent execution or non-Chromium verification. Engines without document scrollend retain the authorized immediate fallback and possible wheel-tail displacement."
  ],
  "confidence": {
    "level": "high",
    "reason": "The candidate’s own green Chromium test demonstrates the mismatch; this is not an inference from missing coverage."
  },
  "challengeClaims": [
    "The green gate does not prove Show disappears whenever its change has been seen: one passing test requires it to remain clickable afterward."
  ],
  "ownerDecisions": [],
  "changeMyMind": [
    "Recheck visibility after manuscript reflow without moving focus or scrolling. In the existing no-scroll case, assert Show disappears without activation, while keeping its first-line and scroll-position checks; rerun the gate on the fix."
  ]
}