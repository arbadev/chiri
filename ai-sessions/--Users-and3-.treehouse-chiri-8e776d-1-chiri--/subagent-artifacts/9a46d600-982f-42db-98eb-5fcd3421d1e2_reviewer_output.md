**Recommendation: hold for one narrow fake-generator fix.** At `22ae60dbfed4e68b22fb58d7ac41afdd06a6aca4`, all four original examples are addressed. The plural rewrite introduces one visible regression on ordinary prose.

### Blocker

`src/adapters/outbound/suggestion/fake.ts:28–31`: `^([A-Za-z]+)s ([a-z]+)` treats any first word ending in `s` as a plural noun and the next word as a verb. With **Improve** on `This works.`, it captures `Thi` and `works` and returns **`A thi workses.`** This is not a demand for model-quality editing: the new rule corrupts a common sentence that the previous fallback preserved. Restrict singularization to known-safe noun/verb pairs, leave other inputs on the fallback, and add `This works.` as a regression case. No general English inflector is needed.

### Verification of prior findings

| Finding | Evidence at the reviewed commit |
|---|---|
| Late completion | `src/domain/session.ts:42` ignores mismatched request IDs for both success and failure. `tests/domain/session.test.ts:59–66` exercises cancellation followed by a new request at the same revision. |
| Revision reuse | `src/adapters/outbound/document/in-memory.ts:21` rejects non-advancing revisions before writing. `tests/contract/document-repository.ts:28–36` checks both reuse and rollback leave stored text unchanged. |
| Markdown and prose | `src/adapters/outbound/suggestion/fake.ts:48–50` retains trailing spaces in the untouched suffix. `tests/adapters/fake.test.ts:31–40` covers the CRLF hard break and `Birds migrate.` → `A bird migrates.` |
| Unbounded history | `src/domain/model.ts:22–23` limits each historical instruction to 500 characters and replacement to 100,000; `src/domain/request.ts:12` caps the array at five turns before generation. |

**Scope:** The assigned SPEC §4.10 correction is clear. No remaining blocker on request correlation, CAS, or input bounds.

**Sources:** Local commit diff and files cited above; supplied gate result.