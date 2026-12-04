## Summary

At `d0766708`, marker-backed retry is fixed, and ordered-list insertion respects the canonical document limit at generation and Accept. **One domain-validation blocker remains.** A separate live-edit edge can offer Accept for a draft that no longer fits, but cannot save it.

## Strengths

- `e2e/stale-passage.spec.ts:147–190` checks the request history and new target after a neighboring edit changes the marker. It also distinguishes filling the line (stale) from removing it (gone).
- `e2e/markdown-io.spec.ts:405–421` creates the trailing paragraph with two real Enter presses, rejects the draft, then verifies typing landed after the list in storage.
- `e2e/stale-passage.spec.ts:123–145` uses center-coordinate mouse clicks on marked and unmarked paragraphs and checks both native selection and stored text. The focus intervention at `src/adapters/inbound/editor/suggestion/decorations.ts:274–279` is limited to primary mousedown inside the marked empty paragraph while focus is in the bar; it does not consume the event.

## Weaknesses

- **[W1] Blocker — `src/domain/model.ts:27–33`.** For a valid two-space-indented fence, the production parser produced exactly one code block, but `decodeSuggestionRequest` accepted an interior blank as `emptyLine`. The editor canonicalizes its own requests; the HTTP decoder does not require canonical input. This leaves the guarantee at `SPEC.md:446` unmet.
- **[W2] Nonblocking — `src/adapters/inbound/editor/suggestion/flow.ts:140–151,265–269`.** A 20,000-unit ordered-list draft fit exactly at 100,000 canonical units. Typing one character in a distant paragraph while the response was in flight raised the canonical result to 100,001; the live carry still succeeded because the raw splice measured 99,992. The draft can appear pending until Accept correctly makes it stale without saving (`:231–236`).

## Questions for Authors

None needed to reproduce either finding.

## Verdict

Hold ENG-K1 sign-off for W1. W2 affects when the writer learns the draft no longer fits, not storage integrity. Confidence: high on the decoder and size computations; the live UI transition was traced, not browser-run.

## Revision Plan

1. Validate indented fences at the request boundary. Test both a blank **inside** one and a genuine blank **after** it.
2. Check the current canonical result before offering Accept when an outside edit consumes the remaining space. Keep the final Accept guard.

## Inline Annotations

> “A top-level fence in canonical Markdown starts in column one.”

**[W1]** True of editor output, not every document accepted by the decoder.

> `const inserted = new Transform(source).replaceWith(range.from, range.to, parsed.content);`

**[W2]** `source` is the request snapshot. Its length check does not establish that the draft still fits on arrival.

## Sources

Local worktree only. The gate and repeated pointer-run counts were supplied, not independently rerun. Final live evidence and S3/S2 integration remain pending.