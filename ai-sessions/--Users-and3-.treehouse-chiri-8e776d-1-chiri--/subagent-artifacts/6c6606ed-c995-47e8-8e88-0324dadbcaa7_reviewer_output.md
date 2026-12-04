**Clear — advance ENG-2 to council review at `ad549c55483cfb230c39565d4f6d8911af2945b0`.** The last blocker is closed. The diff removes `singularExample` and its call; unmatched prose takes the existing fallback rather than undergoing guessed inflection.

**Regression evidence:** `tests/adapters/fake.test.ts:31–34` adds `["This works.", "It works."]` to the exact-output assertion and retains both earlier prose cases. That matches the explicit substitution `[/^this works\b/i, "It works"]` in `src/adapters/outbound/suggestion/fake.ts:21`.

Only the fake and its test changed since round 2. The earlier request-correlation, revision, history-bound and Markdown hard-break fixes are untouched. No further team-review changes requested.

**Sources:** Local diff `22ae60d..ad549c5`; supplied exact-commit gate result.