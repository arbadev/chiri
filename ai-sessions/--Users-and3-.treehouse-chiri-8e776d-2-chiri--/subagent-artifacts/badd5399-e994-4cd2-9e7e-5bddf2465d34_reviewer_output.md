## Summary
No blocker found at `2ac3d1a`. All 13 fixture targets matched their UTF-16 slices. Several structural verdicts were reproducibly wrong.

## Strengths
[S1] The decoder accepted 100,000 UTF-16 units, rejected 100,001, and preserved empty deletion. Mocked CLI tests check credential withholding on both stdout and stderr (`tests/adapters/suggestion/ai-check.test.ts:19–24,94–108`).

## Weaknesses
[W1–W5] Nonblocking: refinement ambiguity, credential-prefix exposure, fixture false passes, a Spanish false failure, and unbounded diagnostic reads.

## Questions for Authors
None blocking.

## Verdict
High confidence in the fixture findings; they do not establish live model quality.

## Revision Plan
Fix the reproduced verdicts before interpreting aggregate PASS. Add focused regressions for the remaining boundaries.

## Inline Annotations
- **[W1]** `src/adapters/outbound/suggestion/prompt.ts:5`: “return the original target exactly” conflicts with revising the latest proposal when it already satisfies the instruction. Specify the no-change baseline separately for initial and refinement turns.
- **[W2]** `src/adapters/outbound/suggestion/draft.ts:11–13`; `scripts/ai-check.ts:78–81`: “`.some(containsCredential)`” runs **after** rationale clipping. A credential crossing the cutoff can leave a printable prefix. Check before clipping and propagate only a withholding flag. No full-key disclosure demonstrated.
- **[W3]** `tests/fixtures/ai/check-draft.ts:75,109–120`: “`replacement.toLowerCase().includes(term)`” accepts “Water seedlings every fortnight.” for evening refinement. Replay also accepted copied “Use a dry drawer.” inline in `expand` and a nested second bullet in `multiblock`. Check whole words, copied context, and sibling count.
- **[W4]** `tests/fixtures/ai/check-draft.ts:26,113`: “`spanish.test(text)`” rejected the valid rationale “Suprimimos rodeos innecesarios.” Make inconclusive language signals advisory.
- **[W5]** `src/adapters/outbound/suggestion/openrouter.ts:72`: “`await response.json()`” buffers arbitrary error bodies for 400/402/403. Cap diagnostic reads and retain status fallback; the errored-body test uses 401, outside this branch (`tests/adapters/suggestion/openrouter.test.ts:92–98`).

## Sources
[SPEC §5](file://[MASKED-PATH]