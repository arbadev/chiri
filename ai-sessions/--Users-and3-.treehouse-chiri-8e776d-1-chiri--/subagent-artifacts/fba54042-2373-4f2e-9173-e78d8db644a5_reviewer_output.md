**Verdict: both round‑2 reports are fixed at `5211f23c8b01284bf5c02872aea29712e6bd6164`. One AC7 blocker remains in the sentence-boundary correction.**

## Closure evidence

- **List fence:** The exact fixture preserves `  > sample` and `  We utilize maps.` byte-for-byte inside the fence, then changes `We utilize maps.` to `We use maps.` **after** the closer. This tests both preservation and resumption of prose editing.
- **Street suffix:** Shorten now returns `The office is on Main St.` for the reported two-sentence input. The contrasting `Dr. Lin arrived.` assertion still passes.
- The verbose log records both fixes and the earlier W1–W3 cases passing. The gate records **117/117 Vitest tests and 1/1 page-load smoke test**.

## Inline annotation — remaining blocker

> `if (end[0] === "." && /\b(?:Dr|Mr|Mrs|Ms|Prof|e\.g|i\.e)$/i.test(edited.slice(Math.max(0, end.index - 8), end.index))) continue;`

Removing `St` entirely fixes the address but also changes **`We visited St. Louis. We left.`** At `c472115`, Shorten skipped the abbreviation and returned `We visited St. Louis.` At `5211f23`, the first period qualifies and the loop stops at **`We visited St.`** This is a direct regression in the changed branch, established by static tracing.

**Minimal correction:** distinguish `St.` introducing a name from `St.` ending an address. Keep the passing `Main St.` assertion and add the `St. Louis` contrast; do not restore an unconditional exception.

## Sources

[Implementation](file://[MASKED-PATH]