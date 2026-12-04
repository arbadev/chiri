**Recommend landing `1983943` for PRD-1.** All four acceptance criteria are met, with no implementation blocker or owner decision. Confidence: high.

| Criterion | Evidence |
|---|---|
| 1. Teaches the flow in the first six lines | The starter is nine lines. Lines 3–4 name the paragraph, give both selection → **Ask** and cursor → **Ctrl/⌘ K**, then say to choose **Improve**. (`src/content/starter.md:1–9`) |
| 2. Gives the writer something worth editing | The heading, three-sentence seed-shelf note and two-item list read like a real draft. Improve visibly replaces “are able to make use of” with “can use”; refining with “shorter” drops the later sentences. (`src/content/starter.md:1–9`; `improve-diff.txt:1`; `report.md:5`) |
| 3. Shows a suggestion within 60 seconds on the fake | Both advertised routes use the visible paragraph and named controls, check **Demo mode**, and require a visible insertion **and** deletion. They passed in 1.2 seconds and 387 ms. The pending state also shows the rationale and decision controls; the existing byte-identical Markdown test passed. (`e2e/first-run.spec.ts:3–18`; `gate.log:38–40`; `improve.txt:54–58`) |
| 4. Round-trips the actual starter | The linked fixture is registered with its four expected blocks and exercised by both normalization and block-range tests. The focused suite passed 19/19. (`tests/adapters/editor/round-trip.test.ts:11–13,23–40`; `report.md:7`; `fixture.log:5–6`) |

**Guardrails:** The supplied gate records typecheck, lint, 325/325 unit and 11/11 browser tests. The report identifies the authorized path and documentation exceptions; no gate weakening, new dependency or provider change is indicated. The before-count is inferred, not a separate baseline run. (`gate.log:2–26,35–49`; `report.md:9–15`)

**Non-blocking risk for the next ticket:** “Select a few words” can sound like *only those words* will change; the demo actually proposes edits across the paragraph. The preview and explicit Accept keep the writer in control. If first-run copy is revised, “Choose the paragraph you want to improve” would set the scope more precisely. (`src/content/starter.md:3–6`; `improve-diff.txt:1`)

I reviewed the supplied evidence without rerunning the app. The timed paths prove the instructions work, not that an unaided novice will discover them; a clean first-run observation showing a writer following either path but unable to reach the diff would change my recommendation.