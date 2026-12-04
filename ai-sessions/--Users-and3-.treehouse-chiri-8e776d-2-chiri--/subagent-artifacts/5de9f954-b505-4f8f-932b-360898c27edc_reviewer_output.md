## Summary

**Revise before marking ENG-K1 Done.** I found three reproducible boundary failures at `a3a0bc6417cd8eb1ea9738b8a2d7e2c447f79574`: the domain accepts a writing target inside fenced code, Accept rejects a valid maximum-length insertion at an ordered-list seam, and retry can discard the draft being refined even though its target paragraph survived. None depends on the pending focus or save-order integration.

## Strengths

- `e2e/markdown-io.spec.ts:329–362` checks the actual editor shape and stored record before Accept, both neighbouring nodes after Accept, theme styling, and restoration by one undo. These assertions cover more than a string-splice test.
- `tests/application/request-suggestion.test.ts:20–31` distinguishes 20,000 from 20,001 UTF-16 units, tests an astral character against one versus two remaining units, and checks that rejected output retains reported usage. The gap is **after** that validation, during contextual serialization.
- The pinned diff adds no dependency or port change. The README distinguishes the labelled demo placeholders from model-quality evidence and identifies the initial Haiku sample as predating the reason check.

## Weaknesses

| Rank | Location | Scenario and shortest safe fix |
|---|---|---|
| **1 · Major — invalid writing target** | `src/domain/model.ts:24–26`; `src/domain/request.ts:14–17` | In the string `` "```txt\na\n\n\n\nb\n```" ``, the editor parser found **one `codeBlock`**, but the request decoder accepted `{from:10,to:10,emptyLine:true}`. Two line feeds on each side do not establish a top-level paragraph. Validate the candidate against canonical top-level paragraph boundaries in a domain-safe helper shared by decode and apply; add this negative case alongside the valid EOF and marker cases. The normal UI does not produce this request. |
| **2 · Major — valid insertion becomes stale on Accept** | `src/adapters/inbound/editor/suggestion/flow.ts:226–237`; `src/domain/document.ts:8–11` | Start with `"1. Intro\n\n"` and propose an ordered list of exactly 20,000 units on the final blank. The parsed passage is within budget. Saving adds the nine-unit `[//]: #\n\n` separator; the persisted document is only **20,019** units, but the recut replacement is **20,009**. `isStale` changed from false to true without a writer edit. Check the 20K limit on the proposed passage and the 100K limit on the final canonical document; do not reclassify verified serializer bytes as generated text when applying the recut. Keep revision and neighbour checks. Test this Accept path and its over-100K counterpart. |
| **3 · Major — retry loses the draft being refined** | `src/adapters/inbound/editor/suggestion/flow.ts:205–209` | Let “Make it shorter” fail on a marker-backed blank, fill the **preceding** blank, then retry. The target is still the same empty paragraph, but its encoding changed from `&nbsp;` to `""`. The carry check succeeded in memory; the retry nevertheless went from **one prior draft to zero** because it compared the raw slices. Treat the two encodings as equivalent for history **only when the mapped old and new targets are both validated empty paragraphs**. Keep resetting history when the writer actually fills the target. |
| **4 · Minor — live code case can pass without printing** | `tests/fixtures/ai/eval/write-code.json:6–12` | A fenced Python block containing only `# Juniper` received **zero instruction, facts, or Markdown failures**. Keep the mock’s labelled placeholder contract; for the live case, add a non-executing print check or explicitly score the behaviour in the archived human assessment. The current score establishes subject and shape, not execution of the instruction. |

## Questions for Authors

None blocks these fixes.

## Verdict and revision plan

High confidence in findings 1–3 from local in-memory checks against the decoder, editor serializer and session logic. Fix those three and add their regression cases before the final gate. For finding 4, distinguish a structural pass from a behavioural pass when recording the lead-run sample.

## Inline annotations

> `markdown.endsWith("\n\n", from)`

**[1]** This also succeeds between lines of the same fenced block.

> `suggestion.replacement.length > insertionLimit(document.markdown.length, original.length)`

**[2]** At persistence this can measure a different string from the passage that was previewed.

> `const resetHistory = original !== undefined && original !== ready.base.markdown.slice(ready.target.from, ready.target.to);`

**[3]** This byte comparison disagrees with the carry rule for the same mapped blank.

> `"instruction": "Write a fenced code block that prints the word Juniper.",`

**[4]** A comment names Juniper without printing it; it passes the present scorer.

## Sources and exclusions

Pinned repository diff, `KANBAN.md:746–752`, and the local files cited above; no external sources. The 16/16 mock, 889/889 unit result, typecheck and browser journeys are **reported evidence**, not reruns by this reviewer. I did not credit the uncommitted gone-on-join test adjustment, run the gate or secret scan, inspect S2/S3 integration, make paid calls, or change files. The final archived eval and KANBAN Done remain pending.