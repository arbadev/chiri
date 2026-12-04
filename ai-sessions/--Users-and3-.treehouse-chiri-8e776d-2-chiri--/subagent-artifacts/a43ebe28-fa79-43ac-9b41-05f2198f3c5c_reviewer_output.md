## Summary

**Two blockers in the fixture checker at `c466877`.** Both affect what AI-2 can report as a passing evaluation. I found no blocker in the production prompt, draft decoder, or provider schema.

## Strengths

- `buildPrompt` keeps the current instruction and refinement history separate from document text. Its collision test checks that embedded delimiters and duplicate selections survive a JSON round-trip without moving the target.
- One Effect Schema supplies the closed, two-string provider schema and the decoder. The rationale limit is enforced locally without requiring provider support for `maxLength`. No port, dependency, existing test, or gate configuration changed.

## Weaknesses

- **[W1] Blocking — the documented checker call silently skips fixture expectations.** `tests/fixtures/ai/check-draft.ts:57` defaults the third argument to `{}`. Using the two-argument call specified by `KANBAN.md:242`, I got `[]` for a *longer* shorten result and `[]` for the injection canary. Conversely, the correct unchanged result failed with `["expected-change"]`. Passing the fixture expectations explicitly produced the correct verdict in all three cases. The fixture tests always pass that third argument at `tests/adapters/suggestion/check-draft.test.ts:31-32`.
- **[W2] Blocking — distinct blockquotes can falsely balance each other’s fences.** At `tests/fixtures/ai/check-draft.ts:45-48`, the scanner keeps an open fence after leaving its quote. Using the code fixture **with** its expectations, replacement `` "Run:\n\n> ```sh\n> npm test\n\nOutside the quote.\n\n> ```" `` and rationale `"Edited."` returned `[]`. The outside paragraph separates two blockquotes; the second quote’s fence cannot close the first. This passes both the balance and preserved-code-block checks incorrectly.

## Questions for Authors

None needed to reproduce either finding.

## Verdict

Return for a fixture-checker correction before AI-2 consumes it. **High confidence:** both findings reproduced against the committed checker. The supplied log records **150/150 unit tests and 1/1 e2e**; the report gives **113/113** as baseline. No gate rerun or live provider check was performed. The report lists council review as pending, not complete.

## Revision Plan

1. Make expectations impossible to omit accidentally. For example, accept the fixture `{ request, expectations }` and draft as the two arguments. Exercise that public call for shorten, injection, and no-change.
2. Do not pair fences across Markdown containers. Add the separate-blockquote reproduction alongside the existing valid nested-quote case; no production parser change is needed.

## Inline Annotations

> `expectations: Expectations = {}`

**[W1]** Omission is type-correct but changes the verdict, including reversing the expected no-change result.

> `if (closesFence(line, fence)) { fence = undefined; fencedBlocks++; }`

**[W2]** Matching the later line’s prefix does not establish that it belongs to the same blockquote.

## Sources

[AI-1 criteria](./KANBAN.md#ai-1--prompt-and-output-contract) · [AI specification](./SPEC.md#5-ai) · [Checker](./tests/fixtures/ai/check-draft.ts) · [Ticket report](file://[MASKED-PATH]