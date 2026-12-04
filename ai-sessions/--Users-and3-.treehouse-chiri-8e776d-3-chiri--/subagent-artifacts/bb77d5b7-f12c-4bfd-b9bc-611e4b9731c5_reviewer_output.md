**Recommend landing `aef2c871`. W1 is fixed; no concrete blockers remain.**

## Verification
- The committed redactor passed **12/12 positive checks**: raw 8-bit CSI, literal UTF-8 CSI, and both hex-letter cases of JSON-escaped CSI, across all three affected families. Each produced one hit and masked only the credential bytes.
- **No new UTF-8 lookalike hits:** I checked every other Unicode scalar whose UTF-8 encoding ends in `0x9B`, followed by the same `32m` suffix. All 17,373 scalars stayed silent and byte-identical across all three families: **52,119 negative checks**.
- The supplied logs show three targeted failures before the fix, then 23/23 submission tests, 462/462 unit tests, 82/82 gate checks and zero scan hits. Median benchmark time remained **0.39 s**.

## Inline annotation
> “0x9B introduces CSI alone or as UTF-8 C2 9B, not at the end of another UTF-8 character.”

**[W1 — resolved]** The lookbehind implements that distinction on the scanner’s byte-preserving input. The regression matrix covers all three encodings and two-, three-, and four-byte lookalikes.

## Sources
[CSI matcher](./scripts/secret-scan.mjs#L9-L13) · [Regression matrix and byte assertions](./tests/scripts/submission.test.mjs#L92-L124)