## Summary and verdict

**Three release blockers remain in ENG-13 backup retrieval at `63cf617`.** The replacement starter now correctly hides the old document’s words, and the failed shared-create branch resumes the outstanding save. The remaining failures concern whether the writer can retrieve a backup at its **own** address.

## Findings and inline annotations

1. **Shared: the owner’s only recovery opportunity is consumed before the server answers.** Start with the matching-ID damaged checkpoint from `tests/shared/documents.browser.ts:535`, seeded **once**. Open `/` while the remembered row is missing, restore the row, then open its address. The replacement correctly shows nothing, but the original address also has no **Copy my previous draft**. The same loss of access occurs if the first read of an existing row fails during a database outage.
   > `if (prefix !== pendingPrefix) storage.removeItem(key);` — `src/adapters/outbound/document/local-storage.ts:181`

   `src/composition/browser.ts:292–311` reads and removes the pending entry before opening the server document; subsequent opens do not consult the backup. The positive regression is misleading: `await page.addInitScript` at `tests/shared/documents.browser.ts:536` reinstalls the checkpoint on the second `page.goto` at line 545. **Fix:** retain the checkpoint until its owner can offer the words. Seed it once in the test and keep both the replacement-negative and owner-positive assertions.

2. **Browser: a damaged tab-only checkpoint with readable words produces an empty error sheet.** With no local primary, open `/d/<id>` with `chiri:pending:<id>` containing the matching ID, `revision: -1`, and string Markdown. The writer sees the unreadable notice, but neither the words nor a copy control.
   > `if (!restored && recovered) return yield* Effect.fail(new RepositoryError());` — `src/composition/browser.ts:47`

   The opener already has the backed-up text but discards it. The fallback rejects the same envelope and returns `refusal(null)` at `src/adapters/outbound/document/local-storage.ts:130–140`. **Fix:** carry the ownership-checked text to the unreadable sheet. Extend `e2e/collaboration.spec.ts:96` to assert retrieval while retaining its no-editor/no-relay checks.

3. **Browser: folding a separate exit history hides its backed-up words.** Reopen a healthy saved document with one closing checkpoint for the **same ID** but an independent history containing different words. The primary opens unchanged. The exit is backed up and cleared, but there is no notice or way to copy its words.
   > `previousDraft: recovered ? latest.document.markdown : null` — `src/adapters/outbound/document/local-storage.ts:305`

   `collect` backs up the rejected exit at line 239 without returning its text; `recovered` is false whenever the primary history is readable (line 289). `tests/adapters/editor/collaboration.test.ts:270–287` already constructs this case and checks backup bytes, not writer access. **Fix:** surface the rejected same-address exit at the point of recovery and assert that copying returns its Markdown, not the primary’s. No backup browser is needed.

## Sources

Exact-HEAD implementation and tests cited inline; supplied [ENG-13 report](file:///Users/and3/.firstmate-projects/8e776d9a503bd6e79c15f04a833fac9f38923fc13bc3990d8569e2592a32477b/data/chiri-eng-13/report.md). Static review only; no tests, servers, or external actions. The final full gate was not independently verified.