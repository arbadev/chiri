{
  "recommendation": "Hold for AC3. Show change and the leave question meet their criteria. The clean-conflict instruction works after a refused Accept, but can send a writer back to the same outdated text after an ordinary save conflict.",
  "evidence": [
    {
      "claim": "Blocker — AC3, both stores. Two writers open revision 0. A saves revision 1; B types, loses an ordinary autosave, then undoes only B’s typing. B now sees “Reopen the document to see it” because the text matches B’s revision-0 baseline. But B remains dirty, and an ordinary autosave never set acceptRefusal. On reload, needsDraft() therefore returns true, checkpoints revision 0, and opening prefers that checkpoint over A’s different revision 1. The writer sees a conflict again, not A’s words. This is a source-traced counterexample, not a claimed browser run.",
      "sources": [
        "src/adapters/inbound/editor/editor-surface.tsx:187–191,226–245,255–265,288–299,318–326",
        "src/composition/browser.ts:33–53,141–155"
      ]
    },
    {
      "claim": "The two clean refused-Accept paths do preserve the proposal and reopen the winner. They do not cover undo after an ordinary autosave conflict; the recovered-draft test checks the banner transition, not what reload opens.",
      "sources": [
        "e2e/user-journey.spec.ts:1049–1072",
        "tests/shared/documents.browser.ts:67–95",
        "e2e/save-states.spec.ts:158–179,335–349"
      ]
    },
    {
      "claim": "AC1 and AC5 met on Chromium: one named Show change, desktop floating or phone docked, leaves the arrival caret and reading position intact. Trusted pointer and keys reveal above and below at both widths; still clicks reveal by the first frame, moving clicks wait for scrollend. Real Backspace retires Show with zero scroll and the intended caret. The arrival uses a polite announcement.",
      "sources": [
        "e2e/editor-polish.spec.ts:826–949,952–979,1066–1097",
        "src/adapters/inbound/editor/editor-surface.tsx:408–411",
        "captures/1280-light-show.png",
        "captures/360-dark-show.png",
        "logs/wheel-matched-restart.log:57"
      ]
    },
    {
      "claim": "AC2 met: Stay visibly starts focused; neither modifier’s K, Enter or O escapes the question. Tabs wrap, Esc/Enter/Space preserve draft and caret, and explicit Leave opens the destination.",
      "sources": [
        "src/adapters/inbound/editor/editor-surface.tsx:123–143,448–454",
        "e2e/document-menu.spec.ts:225–286",
        "captures/360-dark-stay.png"
      ]
    },
    {
      "claim": "AC4, AC6 and AC7 supported: S2/S3 and journey checks pass; walk and spec reflect the interactions. Exact-head gate: 937 unit, 343 Chromium, zero secret hits; isolated shared suite: 17 passed, stack removed. No experience-scope guardrail violation identified.",
      "sources": [
        "SPEC.md:143–145,179–199,248–255",
        "docs/user-journey.md:119,130,147",
        "logs/gate-38be23c-3-workers.log:26,377–390",
        "logs/shared-38be23c.log:145–156",
        "report.md:10–25"
      ]
    }
  ],
  "assumptions": [],
  "risks": [
    "Older browsers without scrollend retain immediate reveal during a glide (src/adapters/inbound/editor/suggestion/controls.tsx:140–150).",
    "No tests or servers run; no shell tool was available to independently retrieve the requested Git diff. Reviewed exact-head sources, captures and supplied logs."
  ],
  "confidence": {
    "level": "high",
    "reason": "The conflict-copy comparison and checkpoint decision use different conditions on the same ordinary-save path."
  },
  "challengeClaims": [],
  "ownerDecisions": [],
  "changeMyMind": [
    "Demonstrate that undo after a losing ordinary autosave followed by same-tab reload shows the winner in both modes, or select wording that matches actual recovery without changing save order."
  ]
}