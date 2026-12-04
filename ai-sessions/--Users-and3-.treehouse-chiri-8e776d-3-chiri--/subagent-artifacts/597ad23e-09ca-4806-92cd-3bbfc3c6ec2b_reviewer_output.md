## Summary
**One must-fix for AC7:** all eight families pass the explicitly listed positions, but the three `sk` families remain unmasked after a valid alternate encoding of the same ANSI color command.

## Strengths
- `tests/scripts/submission.test.mjs:86–124` checks all eight families, exact masked bytes, JSON validity, and allowlisted scan/mask diagnostics. The other five regexes are unchanged. No scanner parsing, reserialization, or dependency was added.
- In-memory overlap checks against `scripts/secret-scan.mjs:77–93` produced two detections but one exact replacement for both assignment and bearer overlap. Ordinary embedded `sk` runs stayed quiet.
- The supplied logs show 3 targeted failures before, 23/23 submission tests after, 462/462 unit tests plus 82 gate checks, and zero scan hits. Median benchmark time was 0.39 s before and 0.36 s after, within the 2× budget.

## Weaknesses
- **[W1] Major — `scripts/secret-scan.mjs:10`:** CSI can start with the single C1 control U+009B instead of `ESC [`. With the same `32m` color parameters, the committed redactor reported **0/3 families** and left every byte unchanged for raw 8-bit CSI, UTF-8 CSI, and JSON-escaped CSI.

## Questions for Authors
None.

## Verdict
The named matrix passes; AC7 needs a narrow correction. High confidence: the missed cases were checked against the committed redactor, not a reconstructed regex.

## Revision Plan
Recognize the alternate CSI introducer without relaxing the ordinary token boundary. Add raw and JSON-escaped regression rows with the existing byte-identity and non-disclosure assertions.

## Inline Annotations
> “Match JSON escapes and ANSI CSI sequences forward; capture only the key for masking.”

**[W1]** The capture is correct. The CSI branch recognizes the two-character introducer but not its single-control equivalent.

## Sources
[Scanner](./scripts/secret-scan.mjs#L10) · [Regression matrix](./tests/scripts/submission.test.mjs#L86) · [Acceptance criteria](./KANBAN.md#L486). No external sources inspected.