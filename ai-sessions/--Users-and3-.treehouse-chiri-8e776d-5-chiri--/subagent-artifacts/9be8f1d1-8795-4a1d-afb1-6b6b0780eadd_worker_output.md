**Clear — no required change at `ff3e8a620ce4e28f6ba54bbdb9a58f4321a20e1b`.**

The desktop CSS packs Reject and Accept from the right *before* fitting the reason. If the reason cannot fit beside both, it takes the full row above them; neither button is orphaned (`src/adapters/inbound/editor/editor-surface.module.css:103–113`). The unchanged DOM keeps the focus order Refine → Accept → Reject (`src/adapters/inbound/editor/suggestion/controls.tsx:91–95`).

The browser scenario uses the genuine fake-provider short reason, the medium boundary case, and the supplied sentence including its period. It waits for the bar animation and samples all geometry in one evaluation (`e2e/editor-polish.spec.ts:205–209,227–264`). The captures confirm:

| Case | Result |
|---|---|
| 1280px, short | One line beside both decisions; bar unchanged at 102px high. |
| 1280px, medium | One full-width reason row above both right-aligned decisions. |
| 1280px, model sentence | Improved from four lines at 244.13px to two at 534.61px of 535px inner width. Both decisions start 8px below the reason; bar height 154.78px. |
| 360px, model sentence | The entire passage, y=78.81–251.59, is below the header (78.55) and above the dock (542.83). |

Evidence: `scratch/before-reasons.log:7–8` and `scratch/after-reasons.log:1–4,7–10`; the supplied screenshots agree. No files changed and no tests, servers, or browsers were run for this review.