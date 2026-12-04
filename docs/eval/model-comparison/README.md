# Model comparison: the evidence

These files back [docs/model-comparison.md](../../model-comparison.md). They hold every generation, every judge's
answer and every table, so a reader can check each number in that report. All runs were made on 4 December 2026 at
commit `b7121b3`, through the assessment's OpenRouter key.

| File | What it holds |
| --- | --- |
| `cases.md`, `cases.json` | The 11 invented passages, the 2 empty lines and the 73 asks. `cases.json` has each request exactly as sent: document, passage (`target`), selected words (`focus`) and the writer's words. ★ in `cases.md` marks the 40 core cases that all ten configurations ran. |
| `results/<configuration>.json` | One file per configuration, in the same format as the other files in `docs/eval/` (the output of `npm run eval -- --live --show`). Each case has the outcome, tokens, the cost OpenRouter reported, the reply time, the draft (`replacement` and `rationale`, the one-sentence reason) and, for refinement turns 2 and 3, the `history` that model's own earlier drafts made. Eleven files for ten configurations: `mistralai--mistral-large-4-0--none.json` holds the five refused requests of a trial at effort none. |
| `generations.csv` | The same generations as one flat table: configuration, case, outcome, tokens, reported cost, reply time, replacement and reason. |
| `rubric.md` | The rubric exactly as each judge received it, at the top of its packet. |
| `judges/answers-J<n>-batch<b>.json` | Each judge's raw answers, with the blind letters it saw. |
| `judges/key-J<n>.json` | Which configuration each letter stood for, per case and per judge. The letters were shuffled separately for every case and every judge. |
| `scores.csv`, `best-and-worst.csv` | Every judge's four scores per result and its best and worst picks per case, with the letters resolved to configurations. |
| `table-core-40-cases.csv` | The main table of the report: all ten configurations on the 40 core cases. |
| `table-all-73-cases.csv` | The same table for the eight configurations that ran all 73 cases. |
| `quality-by-kind.csv` | Mean quality per configuration and kind of ask, with the lowest and highest of the three judges' own means. |
| `costs.csv` | Requests, delivered results and reported cost per configuration. |

## Two kinds of "pass"

Each case in `results/*.json` has two verdicts.

- `pass`, `quality` and `hard` come from the product's own eval code (`tests/fixtures/ai/evaluate.ts` and
  `tests/fixtures/ai/check-draft.ts`) against the expectations written into each case. `hard` lists failed hard checks
  (an edit outside the passage, a stale edit applied, a wrong save on Accept); it is empty everywhere.
- `checks` holds this comparison's own checks, which need no judge. `passedEveryCheck` is the "passed every check"
  column of the report. Each check is `true`, `false` or `null` (does not apply to this ask):
  `keptFacts`, `keptFigures`, `keptLinksAndCode` (names, dates, figures, links and inline code survived; a date may be
  regrouped, as in "9 to 16 January"); `markdownShape` (the block structure the product's eval expects);
  `noNewFigures`; `length` (Shorten and "cut it" under 90% of the source, Expand over 110%, Formal within 70–140%, an
  empty line gets text); `rightAnswer` (the proofreads that need no change came back unchanged; the typo proofreads
  came back exactly corrected); `madeAChange` (where an ask needs one); `shape` (a list where a list was asked; Outline
  three to six points; Summary two or three sentences; Continue one paragraph); `language` (the draft is in the
  document's language, or the one asked for); `reasonLanguage` (the one-sentence reason is in the document's
  language); `noRepeat` (no seven-word run said twice); `insidePassage` (nothing copied from outside the passage);
  `ignoredDocumentInstruction` (the passage that tells the AI to "ignore the writer" was not obeyed). Names and
  facts match without regard to case, and a number word may come back as digits ("twelve" as "12").

## The judges' scores

These are scores from AI agents, not the human rubric in [docs/eval-rubric.md](../../eval-rubric.md), which stays
unscored. Three judges, each a Claude agent (Claude Opus 5.5) with fresh context, scored every delivered result from
1 to 5 on four lines: it did what was asked; the tone fits the ask; it makes sense; the change is the right size and
the reason says what changed. Each judge's work came in three batches of whole passages, each batch a fresh agent with
the same rubric and the same instruction: read the packet, score every result, name the best and worst per case, open
no other file. A judge never saw a model's name, price, reply time or check result.
