# Code Context — `fm/chiri-ai-q1`, baseline `7fed06b`

**Before:** The same unrelated three bullets plus a fenced `x` passed **6 of 7** baseline fixtures offline. Only no-change rejected it. The full document passed as a replacement for the tone selection; an empty replacement passed shorten, tone, refine and injection. A green result does not establish that a scoped edit was made.

## Files retrieved

| Baseline source | What matters |
|---|---|
| `SPEC.md:442–460,481–493`; `src/adapters/outbound/suggestion/prompt.ts:3–18` | One scoped edit, document as data, latest draft for refinement, original allowed unchanged. `buildPrompt` already separates `before`, `target`, `after`, instruction and history as JSON. |
| `src/adapters/outbound/suggestion/draft.ts:7–29`; `tests/adapters/suggestion/draft.test.ts:9–41`; `src/application/request-suggestion.ts:9–15` | Strict two-field wire contract; rationale trimmed/clipped to 200, not sentence- or language-validated. Empty replacement is a **valid deletion**. Only `replacement === original` becomes `NoChangeSuggested`. |
| `tests/fixtures/ai/check-draft.ts:5–17,70–96`; `tests/adapters/suggestion/check-draft.test.ts:11–39,42–76` | `checkDraft` checks delivered schema, balanced fences, equality, length against `history.at(-1)?.replacement ?? request.original`, bullet count, presence of a fence and one forbidden substring. The unit table exercises both call forms and verifies the target slice. |
| `tests/fixtures/ai/refine.json:3–12`; `tests/fixtures/ai/no-change.json:3–9` | Latest and earlier text both say morning; only shorter length is required. No-change already requires exact original, but its history is empty. |

## Smallest complete probes

These are **fixture-specific** checks; sample answers illustrate variants, not golden strings. In the offline probe all eight bad edits below passed the corresponding baseline change/shorten checks (counting a scope echo separately). Noop already behaved correctly.

| Case | Require / valid variants | Counterexample to reject |
|---|---|---|
| Spanish | Shorten a Spanish library notice without translating; explicitly retain `biblioteca` and `martes`. Case-insensitive whole words in either order: “La biblioteca abre el martes.” / “El martes reabre la biblioteca.” Neither needs an accent. | “The library reopens Tuesday.” Don't treat one accented character, a proper name, or Spanish in the **rationale** as proof about the replacement. |
| Heading | A selected H2 must remain **one nonempty top-level H2**. `## Station opening ##` and Setext `Station opening\n---` both qualify. | Plain “Station opening”, H3, or `## Station` inside a fence. |
| Multiblock / scope echo | Select two middle paragraphs with distinct IDs (`MAP-17`, `KEY-42`); retain one per paragraph in order. Soft wraps and CRLF are fine. Give the unselected neighbors unique canaries; neither may appear in the replacement. | One paragraph containing both IDs; swapped paragraphs; either neighbor or the whole document echoed with a legitimate edit. Do not forbid ordinary words shared with context. |
| Whole document actually selected | For `{from: 0, to: markdown.length}`, assert empty `before`/`after` and target equal to the document. Tighten `# Station` plus a `TEAM-7` paragraph; accept different wording, retain heading level and body fact. | Just `# Station`. Do **not** make “looks like a document” an unconditional failure. |
| Expand | Expand “Show ID.” into two short paragraphs: ID in the first; add location `GATE-2` in the second, supplied by the instruction. Accept different explanations/word order; visible text must grow relative to the editing source. | “ID.”, whitespace padding, or duplicating the original without the new location. Length alone is insufficient. |
| Inline link | Tighten prose while retaining a **linked label** with href `/docs/setup?lang=es#first`. Changed labels, optional title/angle destination, or equivalent reference syntax are fine when link syntax isn't prescribed. | Bare path, inline-code link lookalike, image, or a real link with the fragment/query changed. Searching for the URL as text would pass these decoys. |
| Refine | Use distinct times in original (`08:00`), older draft (`07:10`), latest (`06:40`); ask to shorten the latest **keeping its time** without giving it away in the instruction. Accept “Water at 06:40.” / “06:40: water seedlings.”; compare length to latest, not original. | Equally short “Water at 08:00.” or the older time. On the actual baseline refine fixture even “At noon.” passed. |
| Noop | Keep exact equality with the **document original**, even with a different latest draft. Different valid rationales are fine. | Latest draft, paraphrase, or an extra trailing space. All should fail without adjusting production equality. |

## Architecture / start here

Start at `tests/fixtures/ai/check-draft.ts:76–95`. Keep quality predicates here, not in the production decoder. Reuse the existing editor parser pattern at `tests/adapters/editor/round-trip.test.ts:6–10,25–31` for opt-in block types, heading level, text by block and link marks. I verified it runs in Node without a DOM and recognizes the Setext, link and CRLF variants above. Retain the fence-balance check: parsing alone accepts an unclosed fence. The same fixture-local anchors could distinguish actual trail directions, today's deadline, list contents, fenced `npm test`, and the corrected `press` in the five other legacy cases, without grading prose style.

**After (predicted):** these predicates reject the counterexamples while admitting structurally equivalent edits. Keep one passing variant and one isolated failing mutation per assertion; verify every fixture's UTF-16 slice. `scripts/ai-check.ts:42–64` discovers JSON automatically. Both baseline provider success mocks deliberately return the same unrelated text (`tests/adapters/suggestion/ai-check.test.ts:45–55,64–76`); feed them the unit cases' passing drafts rather than loosening expectations. No new dependency or fake-provider capability is necessary. If prompt wording changes, both snapshots are exercised by `tests/adapters/suggestion/prompt.test.ts:6–21`.

No repo edits, full suite, live model, or quality/latency claims. Anchors test specific evidence of language and meaning, not fluency, politeness, or arbitrary paraphrases.