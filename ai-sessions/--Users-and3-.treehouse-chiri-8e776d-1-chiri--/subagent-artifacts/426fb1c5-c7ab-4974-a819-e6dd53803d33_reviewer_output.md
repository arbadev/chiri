## Summary

Two blockers in `5514d43`: the new glob detection changes how existing literal source names resolve, and an unmatched glob can print a credential-shaped name.

## Strengths

- [S1] `tests/scripts/submission.test.mjs:123–141` checks the exact manifest and copied bytes for overlapping file selections, excludes an unmatched sibling, and verifies that a differing copy is not overwritten.

## Weaknesses

- [W1] **Blocker — wrong source selection.** `scripts/collect-ai-sessions.mjs:18` now treats `?`, `[` and `{` as glob syntax where the previous collector treated them literally. A previously valid literal directory named `team[1]` can now select sibling `team1` instead. SHA-256 would verify that sibling’s copies, not detect the selection error. This breaks the unchanged-folder requirement.
- [W2] **Blocker — credential disclosure on a miss.** `scripts/collect-ai-sessions.mjs:19` includes the raw pattern in its error before `regular()` checks any name; line 72 prints it. `tests/scripts/submission.test.mjs:144–155` checks non-disclosure for an **existing** credential-shaped filename, not an unmatched pattern containing one.

## Questions for Authors

None needed to resolve the findings.

## Verdict

Not clean. High confidence from static inspection. The reported 287 unit tests, one browser test and zero scan hits were not independently rerun.

## Revision Plan

1. Preserve the previous literal-name behavior or make extended glob syntax explicitly opt-in. Add a fixture containing both a bracketed literal name and its potential glob match.
2. Omit the raw pattern from the no-match diagnostic; identify the source by manifest line instead. Cover this error branch with a synthetic non-disclosure assertion.

## Inline Annotations

> `const matches = /[*?\[{]/.test(absolute) ? globSync(absolute) : [absolute];`

**[W1]** The syntax decision happens without distinguishing an existing literal source from a pattern.

> ``if (!matches.length) throw new Error(`No sources match ${pattern}`);``

**[W2]** This diagnostic bypasses the filename guard entirely.

## Sources

Local commit `5514d43` and its parent diff only; no external sources or real session files inspected.