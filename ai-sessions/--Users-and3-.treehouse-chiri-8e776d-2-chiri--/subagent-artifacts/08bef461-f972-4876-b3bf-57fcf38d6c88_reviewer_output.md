**What this change does:** Accept now merges durable history into the live editor before staging the proposal. That lets it check the mapped passage against its original words on each write attempt. I found no stale-overwrite or unanswered-resend blocker, but **one valid rewrite is rejected at the size boundary**.

## Structured review

**1. Must fix — a rewrite that serializes to exactly 100,000 units can be rejected.** `src/application/request-suggestion.ts:26`, `src/adapters/inbound/editor/suggestion/flow.ts:165`, `src/domain/document.ts:10`. Take a 99,998-unit document beginning `A\n\n1. R\n\n`, and replace `A` with `1. B`. The raw splice would be 100,001 units. The editor joins the lists, producing `1. B\n2. R\n\n`: the removed newline brings the result to exactly 100,000. The application rejects the reply before the editor can check that result. The same raw estimate can mark a fitting pending rewrite stale at Apply. Use the serialized result for the ordinary editor decision; retain the separate raw draft and empty-line limits. Add the shrinking-seam counterpart to `e2e/collaboration.spec.ts:53`. This is a false refusal, not an oversized write.

**2. Should fix — the shared recovery tests exercise a second staging API that the editor never uses.** `src/adapters/inbound/editor/collaboration/shared-accept.ts:25–47`; `tests/adapters/editor/retract.test.ts:108–125,150–160`. The editor passes a callback that checks the mapped passage. The tests pass prebuilt steps instead. For “peer already deleted,” the test expects successful confirmation without Undo; the live editor should find a changed passage, show stale, and **not confirm**. Keep the lost-reply attribution tests, but stage through the production callback and assert the distinct outcome for a deletion stored before the first read. Then remove the object-only branch.

**Evidence:** The shared red log shows the concrete failure: expected `we avoid maps.` at revision 1, got `we savoid maps.` at revision 2. The shared green exercise compares the winner’s Markdown, revision **and sync bytes**, then checks the visible passage and Regenerate. `first-shared.log` reports 7/7; `green-joined.log` reports 1/1 for the expanding seam. `edge-units.log` reports 38/38 without case names or a commit hash. None of those logs demonstrates the shrinking seam in finding 1.

**Verdict: fix 1 first.** Confidence is high in the size arithmetic and test-path mismatch; the shrinking-seam case is a code trace, not an executed reproduction.

## Inline annotations

> `if (replacement.length > replacementLimit(markdown.length, original.length, target.emptyLine)) return Result.fail(new InvalidGeneratorOutput());`

**[1]** This treats the raw splice as the final document size. List joins can subtract bytes as well as add them.

> `const next = typeof stage === "function" ? stage() : stage;`

**[2]** Only the first arm is used by the editor. A green result for the second arm does not establish what the writer sees on a stale deletion.

## Sources

Reviewed the specified local diff, connected callers, tests, SPEC, skills and six proof logs. No external sources. No tests or gates run; the parent owns final-head execution.