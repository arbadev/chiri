The quickstart gives me a clear path from an OpenRouter key to **Ask AI → Improve** without guessing. The README also makes it easy to see what shipped, what was cut, and what the author would do differently. I verified the path against config and the fake-provider test, not with a live request.

### Fix before handing this to a reviewer

- **README.md:11, 38 — Bind the paid quickstart to loopback.** `npm run dev` defaults to `0.0.0.0`, and the suggestion endpoint has no auth. Anyone who can reach the dev server can trigger requests billed to the configured key. Use `npm run dev -- --hostname 127.0.0.1` at line 11 and say specifically that **Compose publishes its port on loopback** at line 38.
- **README.md:57 — Require fake mode for shared browser tests.** Unlike `npm run gate`, `e2e:shared` does not force fake mode. It sends suggestion requests to the running Compose stack, which reads `.env.local` and can inherit the reviewer’s paid key. Tell reviewers to set `SUGGESTION_PROVIDER=fake` and recreate the disposable stack before running the suite.
- **README.md:100, 112 — Submission blocker if this is the final snapshot.** The README correctly says the raw sessions are absent, but the linked `ai-sessions/README.md:3` says they are committed, and `SPEC.md:35` requires them. Mark the linked guide as pending in this snapshot and publish the verified, masked archive before final submission.

### Smaller corrections

- **README.md:49 — Scope the 2 MiB cap.** Say “The relay and shared saves cap history at 2 MiB; browser copies are subject to browser storage quota.” The local browser save path does not enforce the server’s cap.
- **README.md:57, 94 — Name the prerequisites.** `test:postgres` requires `DATABASE_URL`; the OpenRouter repeat command requires `SUGGESTION_PROVIDER=openrouter`, which is not the example’s default. Also qualify “No OpenRouter live run” in the linked `docs/live-checks.md:83` as referring to that older comparison.
- **README.md:67–88 — Link the saved OpenRouter reports if available.** The linked Haiku numbers match the saved JSON; the OpenRouter tables have no comparable artifact to check.

Checked all 14 local README link occurrences, including the screenshot and anchors; the starter selection and provider defaults; Compose and test config; the saved demo and Haiku results; and the co-editing claims against SPEC §9 and the storage and relay code. No files changed. No server, browser, tests, or paid requests ran. The live suggestion and OpenRouter table values remain unverified.