{
  "responses": [
    {
      "claimId": "M",
      "disposition": "accept",
      "reason": "Final: 260 keys per width, zero writes into an inherited selection; local/shared split 160/100 at 1280 and 100/160 at 360. The 1,360 total spans four passes. Mouse and touch placed the caret on the intended blank paragraph. The list preview left revision 1 intact; explicit Accept, Undo and Redo produced revisions 2–4. In both stores A retained its proposal and original text while B’s winning save survived reopening.",
      "sources": [
        "final-evidence-check.log:1–15",
        "table-final-desktop.md:1–17",
        "table-final-phone.md:1–17",
        "empty-final-shared-phone.jsonl:7–17",
        "accept-pair-final-local-desktop.jsonl:5–9",
        "accept-pair-final-shared-desktop.jsonl:2–9"
      ]
    },
    {
      "claimId": "T",
      "disposition": "accept",
      "reason": "Tap and double-tap placed the caret but offered no Ask control; ⌘K opened the idea field at that same caret. Touch-only entry is a disclosed reachability limit consistent with the specified gesture, not a failed insertion or an approval request.",
      "sources": [
        "physical-final-local.jsonl:36–38",
        "captures/final-local-blank-touch-only.png",
        "SPEC.md §2.3"
      ]
    },
    {
      "claimId": "K",
      "disposition": "accept",
      "reason": "With no bar open, ⌘Enter replaced selected prose with a hard break and saved revision 1. That is an editor command, not post-Ask focus loss. Reverse Tab reached Theme’s own toggle; the next reverse Tab reached the title and closed Theme. Forward Tab on phone instead left the web document with Theme open.",
      "sources": [
        "matrix-baseline-local-phone.jsonl:16,186–187",
        "corners-final-local.jsonl:15–17"
      ]
    },
    {
      "claimId": "V",
      "disposition": "accept",
      "reason": "Confirmed: Show change sat 1,139px above the viewport; focus escaped the leave question; Home’s touch hit height was 24px; Shift+Enter narrowed prose from 571px to 160px. None lost Markdown. These warrant fixes, not a reopened blocker or owner decision.",
      "sources": [
        "corners-final-local.jsonl:8–12,18–23",
        "physical-final-local.jsonl:34–35",
        "finishes-final-local.jsonl:1–6"
      ]
    }
  ],
  "recommendationChanged": {
    "changed": false,
    "reason": "The scoped validation meets its experience criteria. No guardrail breach or experience blocker was found. Ready for owner use on 20d387a in the measured fake/local and isolated shared modes only."
  },
  "outOfScopeFindings": [
    "Physical hardware and screen-reader speech remain unverified; conflict protection is not live collaboration. No later SHA is endorsed."
  ]
}