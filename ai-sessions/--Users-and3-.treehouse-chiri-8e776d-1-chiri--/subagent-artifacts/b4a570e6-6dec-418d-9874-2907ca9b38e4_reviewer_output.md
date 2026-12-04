## Summary and verdict

**Hold ENG-2 at `09ef0158`.** The supplied gate passed (87/87 Vitest, 1/1 e2e), but four cases remain uncovered. Confidence: high from static inspection.

**Strengths.** Apply checks document ID, revision and original text before splicing. The generator contract accepts provider-specific `fetch` fixtures without importing a provider.

## Blockers, inline annotations and minimum corrections

1. **Wrong request can become pending — `src/domain/session.ts:39–43`.** `“isStale(event.suggestion, event.document)”` checks the document, not the active attempt. Cancel request A, ask about paragraph B at the same revision, then deliver A’s late success: A becomes pending and passes Apply. A late failure likewise replaces B’s state. Correlate both completion events with the active attempt and ignore superseded ones; test that sequence.

2. **CAS permits revision reuse — `src/adapters/outbound/document/in-memory.ts:21–22`.** `“current.revision !== expectedRevision”` allows saving changed text at revision 3 with expected revision 3. Another writer based on 3 can then overwrite it without conflict. Require the saved revision to advance, and add unchanged/regressing revision cases to the shared contract.

3. **Demo violates the prose and Markdown criteria — `src/adapters/outbound/suggestion/fake.ts:44–55`.** `“body.trim()”` strips the two spaces encoding a Markdown hard break before the next line. Separately, Improve on `Birds migrate.` yields `Key point: Birds migrate.`: no word is removed. Preserve trailing Markdown whitespace and use a substitution rather than a label-only fallback; test both inputs.

4. **Request size is unbounded — `src/domain/request.ts:12`, `src/domain/model.ts:21`.** `“replacement: Schema.String”` permits one history turn containing arbitrarily large text despite §5.7’s bounded-input requirement. Bound historical instructions and replacements, or enforce a total history budget; assert oversized history fails before generation.

**Non-blocking / question for authors:** Was the out-of-scope TypeScript correction in `SPEC.md` approved? List its rationale in the ticket report.

**Sources:** Local commit range, `SPEC.md`, `KANBAN.md`, and named Ponytail skill only.