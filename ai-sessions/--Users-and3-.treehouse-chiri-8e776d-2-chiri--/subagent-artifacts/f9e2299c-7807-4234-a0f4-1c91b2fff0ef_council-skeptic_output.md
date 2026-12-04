{
  "responses": [
    {
      "claimId": "C1",
      "disposition": "accept",
      "reason": "Selecting only the nested rule previously changed unselected ‘utilize’ to ‘use’. Now Ask stays idle, shows the invalid-selection notice and sends zero POSTs. Cursor and whole-paragraph requests still omit focus.",
      "sources": [
        "council-before.log:1",
        "src/adapters/inbound/editor/suggestion/flow.ts:94–101",
        "e2e/selection-focus.spec.ts:69–81,118–130"
      ]
    },
    {
      "claimId": "C2",
      "disposition": "accept",
      "reason": "Capture and underline now clip to the same block. The probe confirms Submit survives the unrelated edit; the separate regression checks the actual Regenerate POST contains exactly ‘utilize paper.’ without the trailing newline. Overwriting the quote still stops locally.",
      "sources": [
        "src/adapters/inbound/editor/suggestion/focus.ts:14–19,29–38",
        "council-after.log:1",
        "e2e/selection-focus.spec.ts:43–66,84–102"
      ]
    },
    {
      "claimId": "C3",
      "disposition": "accept",
      "reason": "At 360px the focus moved from y=1576–1600 to 317–341, fully between header (79) and dock (638). The probe selected ‘utiliz’; the regression checks ‘utilize’ and both bounds. This proves one-line prompting visibility, not every wrapped or pending layout.",
      "sources": [
        "council-before.log:1",
        "council-after.log:1",
        "e2e/selection-focus.spec.ts:105–115",
        "src/adapters/inbound/editor/suggestion/flow.ts:163–177"
      ]
    }
  ],
  "recommendationChanged": {
    "changed": true,
    "reason": "Hold → advance 038c639 to the owner’s landing check. AC1–9 pass with the authorized exceptions; no remaining blocker or downstream contract break identified. Gate: 450/450 unit, 59/59 browser; zero secret hits (gate.log:26,97; secret-scan.log:5)."
  },
  "outOfScopeFindings": [
    "Lowercase sentence joining remains an accepted demo limit; ambiguous or formatted quotes may abstain instead of editing. No paid-model behavior verified (report.md:37,43)."
  ]
}