## Summary
One blocker: memory-only mode can open the starter instead of the writer’s recoverable draft.

## Strengths
[S1] Recorded gates: 432/432 unit tests, 50/50 development-browser tests, zero secret hits. The baseline browser log records 15 failures.

## Weaknesses
- [W1] **MAJOR — `src/composition/browser.ts:45–53`.** Leave one valid `chiri:pending:<id>` checkpoint in sessionStorage, deny only localStorage, then reload. Opening fails before reading the checkpoint. The editor shows the starter and installs no draft-related leave warning. Closing the tab can lose the only copy.
- [W2] **MINOR — `src/adapters/inbound/editor/suggestion/controls.tsx:92–101`; `editor-surface.module.css:53–57`.** At 360px, trigger `GeneratorMisconfigured`. The failure form inherits the prompt grid: the explanation occupies one narrow column, pushing Dismiss below the dock’s visible area.

## Questions for Authors
[Q1] Can the fallback recover a single validated checkpoint without guessing between documents?

## Verdict
Hold for W1. High confidence from control flow; phone layout assessed statically.

## Revision Plan
Cover denied-localStorage recovery with a preexisting checkpoint and leave-warning assertion. Give the failure message a full grid row.

## Inline Annotations
> `markdown: starter,`

[W1] Used even when sessionStorage remains readable.

> `{field("prompt", copy["ask.placeholder"])}`

[W2] Activates the prompting-only layout on failure.

## Sources
[Gate log](file:///Users/and3/.firstmate-projects/8e776d9a503bd6e79c15f04a833fac9f38923fc13bc3990d8569e2592a32477b/data/chiri-eng-h2b/gate-4070892.log)