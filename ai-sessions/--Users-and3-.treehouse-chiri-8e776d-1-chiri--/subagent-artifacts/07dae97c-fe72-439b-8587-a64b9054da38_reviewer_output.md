## Summary

**PASS for AI-2. No merge-blocking code findings** in `364204bc..d8c18c9e`. The supplied gate records 214/214 unit tests, up from 181, and 1/1 browser test. The 33 added tests account for the increase. These are recorded results, not an independent rerun.

## Strengths

- **Wire and scope:** `src/adapters/outbound/suggestion/claude.ts:38–74` uses the pinned SDK with injected `fetch`, zero retries, a 16,000-token cap, and the AI-1 draft schema. The request-shape tests compare the complete body for both fallback settings, so adding sampling or thinking parameters would fail them. Usage stays in the lower-level call; the application port is unchanged.
- **Deadline, cancellation and failures:** `src/adapters/inbound/http/handler.ts:35` passes the request signal into Effect. `tests/adapters/suggestion/claude.test.ts:95–116` checks that cancellation reaches the transport and that a body stalled *after headers* is aborted without retrying. The recorded contract tests cover all required failure mappings. Route tests check that a missing key returns 503 without making a request and that an upstream error containing a sentinel does not expose it in the response, typed failure or captured logs.
- **Fixture evaluation:** `scripts/ai-check.ts:36–51` checks returned drafts against the AI-1 expectations rather than treating a successful HTTP response as a pass. The supplied fake run passes code, no-change and shorten; it fails injection, list, refine and tone. That is evidence the checker distinguishes outcomes, not evidence of live Claude quality.

## Weaknesses

- **[W1] Optional — clarify token accounting on fallback.** `src/adapters/outbound/suggestion/claude.ts:62–65` returns the provider’s top-level counts. Anthropic documents that these cover only the attempt that produced the returned message; an earlier, separately billable attempt can appear in `usage.iterations`. The numbers are correct as serving-attempt usage, but not necessarily the full fixture cost.
- **[W2] Optional — strengthen the CLI regression test.** `tests/adapters/suggestion/ai-check.test.ts:38–42` derives the expected exit status from the CLI’s own labels. If every fake fixture were accidentally marked `PASS` and the CLI returned zero, this test would still pass.

## Questions for Authors

None blocking.

## Verdict

Pass with high confidence for the **mocked-HTTP** acceptance scope. Live provider compatibility remains the intended post-merge manual check.

## Revision Plan

Label the usage as serving-attempt counts if the CLI is used for cost comparisons. Add one assertion that a known failing fake fixture prints `FAIL` and yields exit status 1; there is no need to freeze every fixture outcome.

## Inline Annotations

> `const usage = message?.usage;`

**[W1]** `src/adapters/outbound/suggestion/claude.ts:62` — this is the right source for the serving attempt, not all fallback attempts.

> `expect(fake.status).toBe(lines.some(line => line.includes(" FAIL ")) ? 1 : 0);`

**[W2]** `tests/adapters/suggestion/ai-check.test.ts:38` — this checks consistency between two outputs, not whether a fixture that should fail actually failed.

## Sources

[Anthropic refusal and fallback guide](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback) · [Anthropic structured outputs guide](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)