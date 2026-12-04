## Summary

**Two code blockers; one acceptance-evidence gap.** I reviewed the clean tree at `55c49f9`. The new spec is tracked in that snapshot. The fake is explicitly selected, Playwright cannot reuse a developer’s server, and `npm run gate` includes the suite. I found no production-code change or dependency on the next ticket’s starter text.

## Strengths

- **[S1]** `e2e/core-flow.spec.ts:80–90` waits for a deletion unique to the *second* proposal. A stale first proposal cannot satisfy the refine assertion.
- **[S2]** `e2e/core-flow.spec.ts:93–107` edits the pending paragraph through the UI, verifies Apply is disabled, and checks that the writer’s addition survives regeneration **and** acceptance.

## Weaknesses

| ID | Severity | Finding |
|---|---|---|
| W1 | **Blocker — provider guard** | `e2e/core-flow.spec.ts:35–39,110–114`: the one-shot page route matches `/api/suggestions` on **any origin**. Playwright gives page routes precedence over context routes. A request to a forbidden host with that path can therefore receive the expected mock 429 without failing the test. The mock prevents transmission in this case, but masks the attempted call that `KANBAN.md:370` requires the test to detect. |
| W2 | **Blocker — false green while pending** | `e2e/core-flow.spec.ts:25–32,53–57`: `pending()` verifies the saved record and visible diff, not the live editor document. A preview that changes the editor model without issuing a save can pass. These are distinct artifacts: `src/adapters/inbound/editor/editor-surface.tsx:103–111` handles editor updates separately from persistence. The existing accept test checks live Markdown (`e2e/suggestion-flow.spec.ts:42–47`), but that does not establish the invariant for the refined and regenerated proposals required by `KANBAN.md:371–372`. |
| W3 | **Evidence gap — not a reported test failure** | `KANBAN.md:360,373–374`: the supplied **8 passed in 8.1 s** is a targeted run. It does not establish three consecutive full-suite runs under 90 seconds or a passing full gate. The **323 unit + 9 e2e** baseline is not an after-count. |

## Questions for Authors

- **[Q1]** Does the landing report already contain the three full-suite timings and exact-commit gate result? If so, attach them rather than rerunning solely for this review.

## Verdict

Hold QA-1 sign-off for W1 and W2. Confidence is high in both findings from route precedence and the specific artifacts asserted. **Recommendation, not a blocker:** describe the interceptor as a browser guard for the new spec. The server uses the fake because of `playwright.config.ts:14–18` and `src/composition/server.ts:17–20`, not because Playwright intercepts server traffic.

## Revision Plan

1. Match only the app’s own `/api/suggestions` URL for the one-shot 429. Keep the provider guard scoped to the new file as approved.
2. Add one live-Markdown assertion in `pending()` beside the saved-record assertion. `e2e/suggestion-flow.spec.ts:18–21` already shows how to read the model without counting diff decorations as document content.
3. Record the full-suite timings and gate totals against the fixed commit.

## Inline Annotations

> `await page.route("**/api/suggestions", route => route.fulfill({ status: 429, json: {`

**[W1] `e2e/core-flow.spec.ts:111`:** The path is right; the missing origin lets this handler shadow the guard.

> `await saved(page, paragraph, rev);`

**[W2] `e2e/core-flow.spec.ts:57`:** Keep this persistence check. Also compare the live editor Markdown to `markdown(paragraph)`.

> `- Status: Done`

**[W3] `KANBAN.md:360`:** The targeted result alone does not attest criterion 4.

## Sources

- [Playwright `page.route` precedence](https://playwright.dev/docs/api/class-page#page-route), checked against installed `node_modules/playwright-core/types/types.d.ts:4486–4490`.
- [Playwright `test.abort`](https://playwright.dev/docs/api/class-test#test-abort), checked against installed `node_modules/playwright/types/test.d.ts:6048–6069`.