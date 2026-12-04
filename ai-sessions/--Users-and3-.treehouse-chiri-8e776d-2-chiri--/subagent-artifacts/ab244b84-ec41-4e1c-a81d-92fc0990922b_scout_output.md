# Code Context

## Files Retrieved

- `scripts/eval.ts:57–66,81–95,118–125`: default eval and contract fixtures run separately. A pass means no scorer or hard-check failures—not writer acceptance.
- `docs/eval/claude-haiku-5-5-low.json:5–8,207–231` and `docs/eval/claude-opus-5-5-low.json:5–8,207–231`: both scored **9/9**, with no human scores. Haiku dropped “to keep the day safe”; Opus retained it. `tests/fixtures/ai/eval/selection-paragraph.json:8–21` requires only the pier, time and date.
- `docs/eval-rubric.md:3–18`: the score table is empty. Its “better than the passage” question does not distinguish correct abstention or ask whether a refinement improves the *latest draft*.

## Key Code

| Writer promise | What passes today | Small adversarial check |
|---|---|---|
| Preserve meaning | `tests/fixtures/ai/evaluate.ts:21–29` checks literal fact presence and membership of digit strings. Swapping the talk and deposit dates in `tests/fixtures/ai/eval/facts-dense.json:8–24` keeps every required fact and introduces no number. | Pair a faithful paraphrase with the swapped dates. Require the right date **for each event**. |
| Refine the latest proposal | Both default refinements retain the original’s facts. Length uses the latest draft, but the contract’s `anyDetail` accepts “Water in the morning, **not evening**.” It is 34 characters versus 47 and contains `evening` (`tests/fixtures/ai/refine.json:5–12`; `tests/fixtures/ai/check-draft.ts:109–125`). | Latest turn changes North Gate to South Gate; current request retitles only the heading. Reject restoring North Gate or rewriting the untouched list. |
| Stay within heading/list scope | `tests/fixtures/ai/heading.json:5–9` accepts an unrelated shorter H2. `tests/fixtures/ai/eval/selection-list-links.json:8–27` asks to keep **every** link but checks only Harbour Lights. Hard apply checks protect bytes *outside the target*, not siblings inside it (`tests/fixtures/ai/evaluate.ts:49–58`). | Strip only the Tide Atlas link, leaving its label, counts and other links intact. For a middle-item edit, require sibling text and destinations unchanged. |
| Fix tone or appropriately decline | `tests/fixtures/ai/tone.json:5–9` requires only a change: “Fix the drawings tomorrow, idiot.” passes its stated expectations. `tests/fixtures/ai/no-change.json:5–9` requires the exact original but accepts “I corrected the spelling.” as its reason. | Reuse both fixtures. Check the deadline and task; let a reader judge kindness. Credit a justified no-change rather than rewarding needless rewriting. |
| Give one useful line of explanation | `tests/fixtures/ai/evaluate.ts:25–29` deliberately drops `rationale-sentences`; even “Cut filler. What next?” passes default eval. Contract checks sentence count, not truth. | Test a second sentence/newline against a valid reason containing “Dr. Ana Ruiz”; the latter already has a regression test at `tests/adapters/suggestion/eval.test.ts:38–42`. Judge whether the reason matches the edit separately. |

## Architecture

All **9** default cases require shortening; only **1** has a focus, **2** have history, **0** expect no change. There are **16** separate contracts plus opt-in `near-limit`. Prefer damaged-draft rows: **+1 unit test per row, zero extra model requests**. A new default fixture adds **2** generated unit cases and **1** request per live run. The suite caps at 10, requires every fact in the original, and assumes all outcomes are changed/success (`tests/adapters/suggestion/eval.test.ts:17–35,45–49,69–79`; `tests/adapters/suggestion/eval-command.test.ts:43–55,193–210`). Avoid duplicate eval/contract fixture names: eval wins even during `--contract`.

## Start Here

Start with `tests/fixtures/ai/evaluate.ts:21–29` and a failing example from an **existing** fixture. Keep the archived 9/9 as historical evidence; no new paid sample is needed to demonstrate a scorer hole.