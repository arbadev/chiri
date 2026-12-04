# Code Context

**Recommendation:** Keep the block target authoritative and `focus?: string` advisory. A unique selection in ordinary prose can narrow the fake to overlapping sentences. If the fake cannot establish *which* words were selected, return the full original—not the first match, not a whole-block rewrite.

## Files Retrieved

- `SPEC.md:403-409,445-463,484-496` and `KANBAN.md:68-87,226-243,496-504`: whole-block application, latest-draft refinement, no-change signal, structural fixtures, no paid gate.
- `src/adapters/inbound/editor/suggestion/focus.ts:6-13`, `src/domain/request.ts:6-18`, `src/application/ports/suggestion-generator.ts:7-19`, `src/application/request-suggestion.ts:9-16`: visible quote, optional bounded string, canonical original, full replacement. No second Markdown range is needed.
- `src/adapters/outbound/suggestion/prompt.ts:3-17`, `src/adapters/outbound/suggestion/claude.ts:45-62`, `src/adapters/outbound/suggestion/openrouter.ts:75-88`: one prompt feeds both providers. `tests/adapters/suggestion/prompt.test.ts:6-22` checks both no-focus snapshots and delimiter injection.
- `src/adapters/outbound/suggestion/fake.ts:8-19,48-106,113-165`: rules, surrounding-Markdown protection, offset-aware emitter, exhausted-refine and scripted behavior. `tests/adapters/fake.test.ts:8-86,106-135` covers existing contracts.
- `tests/fixtures/ai/check-draft.ts:90-132`, `tests/adapters/suggestion/fixture-cases.ts:16-45`, `tests/adapters/suggestion/check-draft.test.ts:16-23`: independent structural oracle, registered good/bad drafts, and real target-slice assertion.

## Key Code

`source = history.at(-1)?.replacement ?? original` and `if (result === source || result === original) return { replacement: original, rationale: noSuggestion }` are important. Returning `source` after an exhausted refine would re-offer the last edit. `emit(piece, prose)` already limits which bytes enter `paragraph`; don't run the fake on a detached substring that might have come from a fence, link, or code span.

## Architecture

1. **Prompt.** Serialize the optional quote inside user JSON (`document.focus`), never interpolate it into system text or instruction. Add a *static* focused rule: edit only the sentence(s) intersecting the quote; return the **entire target**, copying other sentences, separators and repeated wording exactly. Same focus on refinement; return the original if ambiguous or no further edit. A general “unless the instruction cannot be met otherwise” lets an unfocused rewrite through. Keep absent-focus behavior/snapshots; assert JSON round-trip for a focus containing quotes, newlines and fake instruction markers.
2. **Fake.** Locate the full, exact quote **within `original`**, not `markdown` or the latest draft. Require a nonblank focus and `first !== -1 && first === original.lastIndexOf(focus)`. Only rely on this in text known to be literal prose. Example: visible `utilize` selected in `We uti**liz**e maps. They utilize the route.` has a *single raw match in the wrong sentence*. Abstain on ambiguous/unsupported Markdown, missing quotes or whitespace-only focus; never silently drop the hint. A conservative plain-prose guard is cheaper than a rendered-to-Markdown map.
3. **Window and splice.** Segment the literal target into sentences (standard `Intl.Segmenter`, already used at `tests/fixtures/ai/check-draft.ts:24-25`). Take the first/last sentence intersecting non-whitespace selected text with half-open UTF-16 bounds. Leave boundary whitespace outside the editable window. Save the original prefix/suffix. On refine, use the middle of `source` only when both unchanged exteriors still fit without overlap; this works even when the first edit removed the focus text. Clip the existing context-aware emitter to the middle, stitch back the exact exteriors, then use its normal no-change checks. Do not change no-focus Shorten, `noop` or `fail:<tag>`. [ECMA-402, Segments.containing](https://tc39.es/ecma402/#sec-%segmentsprototype%.containing); installed signatures `node_modules/typescript/lib/lib.es2022.intl.d.ts:23-45,68-88`.

## Start Here

Open `src/adapters/outbound/suggestion/fake.ts:48-106` first. Then add two regular `tests/fixtures/ai/*.json` cases with independent literal **prefix/suffix** expectations, e.g.:

| Case | Target / focus | What must fail |
|---|---|---|
| Middle sentence | `We utilize old maps. We actually mark the trail. We utilize new maps.` / `mark the trail` | Changing either `utilize` outside the sentence, even if the middle was correctly tightened. |
| Repeated text | `We actually utilize maps here. We actually utilize maps there. We utilize boats.` / `utilize maps there`; repeat the entire second sentence in a block *before* the target too. | Editing the near-identical first sentence, both copies, or the tail. Only the second can change. In a fake unit variant, use just `utilize maps`: genuinely ambiguous inside this target must return the original. |

- `checkDraft`: add one `outside-focus` failure for `!startsWith(prefix) || !endsWith(suffix) || replacement.length < prefix.length + suffix.length`; retain `expected-change` for both positive fixtures. No golden rewrite, `includes` checks, or oracle computed by the production locator. Add fake tests for a multi-sentence focus, an unmatched formatted quote, and refinement after the quote disappears.
- `scripts/ai-check.ts:54-78` discovers regular JSON automatically. `tests/adapters/suggestion/ai-check.test.ts:14-16,34-56,137-145` keys mocked replies by **original**: give the fixtures distinct original targets and entries in `fixture-cases.ts`. Assert both focused names PASS in the fake leg; the full fake suite deliberately tolerates failures on unrelated capabilities. No CLI or gate config change. Update counts in `SPEC.md:494-496` and `docs/live-checks.md:25` (16 regular; near-limit still opt-in).
- `e2e/core-flow.spec.ts:38-49,86-97` currently double-clicks one word yet requires Shorter to delete the other sentence. Preserve that existing *whole-block* test via cursor Ask or explicit whole-paragraph selection, and add a separate focused test. `e2e/suggestion-flow.spec.ts:29-44` uses geometrical click/Shift+Left; explicitly select an editable word rather than assuming which character layout picks.

**Skipped / risk:** No project edit, test, server, environment-file access or provider call. A bare quote cannot distinguish identical occurrences within one target. Prompt and mocked fixture checks do not guarantee live-model compliance; a hard runtime guarantee would also require rejecting a returned draft with changed exteriors.
