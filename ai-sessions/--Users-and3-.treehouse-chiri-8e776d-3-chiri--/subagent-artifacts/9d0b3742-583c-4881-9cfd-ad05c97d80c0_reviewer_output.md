## Summary

**Block landing: masking can delete an unrelated field from valid multiline JSON.** I reproduced this in memory against `e45d0013`, using the candidate’s `inspect` implementation with only the file stream replaced.

## Strengths

- `tests/scripts/submission.test.mjs:155–207` replaces the refusal expectation with exact masked bytes, hit lines, and checksum assertions. Compact nested JSON and the plain own-line suffix also passed independent in-memory checks.

## Weaknesses

- **[W1] Blocker — data loss and under-masking.** `scripts/secret-scan.mjs:143–159` decides whether input is JSON one physical line at a time. In a valid multiline object, I placed the opening header in one string, an unrelated `keep` field next, and the footer in a third string on the same physical line. Scan reported one hit on line 2; masking deleted `keep`. In a separate pretty-printed object with **no footer**, masking left the remainder of the opening string exposed rather than masking to its closing quote.

## Questions for Authors

None needed for disposition; both failures are exact-byte mismatches against the stated requirement.

## Verdict and revision plan

**Block, high confidence.** Track JSON string boundaries across physical lines without buffering the whole file. Add both reproductions to the existing exact-byte fixture table, retaining its hit-line and checksum assertions. The recorded 466 unit passes, 82 e2e passes, and zero-hit scan do not cover this formatting case.

## Inline annotations

> `json ??= record.includes('"') && isJson(record);`

**[W1]** A property line is not a standalone JSON document. This sends valid JSON to the plain-text path.

> `if (end >= 0 && end < next) return offset + end + footer.length;`

**[W1]** Once on that path, a sibling’s footer can terminate the mask across intervening fields.

## Sources

Local candidate source, tests, and supplied gate/scan logs only; no external sources. No real sessions inspected, full gate rerun, or peak-memory measurement performed.