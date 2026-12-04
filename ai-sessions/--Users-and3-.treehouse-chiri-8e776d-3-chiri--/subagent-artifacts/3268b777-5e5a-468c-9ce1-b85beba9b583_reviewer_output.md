## Summary
**Both prior blockers are closed at `92fe785`.** The 429 mock is limited to one request on the configured app origin. The pending check now compares live editor Markdown and the persisted document independently, including after regeneration.

## Strengths / Inline Annotations
- **[S1]** `page.route("/api/suggestions",` and `{ times: 1 }` (`e2e/core-flow.spec.ts:113–115`): Playwright resolves the path against `baseURL`, so another origin cannot consume the one-shot mock. Retry must then reach `pending` without that mock.
- **[S2]** `editor?.getMarkdown())).toBe(markdown(paragraph));` followed by `await saved(page, paragraph, rev);` (`e2e/core-flow.spec.ts:58–59`): visible diff marks must coexist with unchanged live Markdown and an exact saved `{ id, markdown, revision }` record. A missing editor fails the comparison rather than skipping it.

## Weaknesses / Questions
No remaining blockers or recommendations within the two-fix scope. No open questions.

## Verdict / Revision Plan
High confidence in the source-level closure. No edits needed. The eight targeted passes are reported, not independently rerun; the post-fix full rerun remains unverified.

## Sources
Local repository only: `e2e/core-flow.spec.ts`, `playwright.config.ts`, `KANBAN.md` (QA-1), `SPEC.md` (D6).