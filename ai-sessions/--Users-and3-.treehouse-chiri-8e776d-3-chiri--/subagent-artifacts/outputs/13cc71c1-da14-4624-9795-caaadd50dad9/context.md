# Code Context

## Start here
`e2e/suggestion-flow.spec.ts:9–57` already has the fixture and the correct oracle: `markdown(editor)` serializes Tiptap’s document, not DOM text polluted by the `del`, `ins`, and rationale decorations. `setup` waits for hydration, sets Markdown, and clicks the target block. Its default text has two sentences, so Improve then Shorter produces two distinct drafts.

## Files retrieved / key code
- `KANBAN.md:358–377`, `SPEC.md:64–78,120–149,498–510`: QA-1 owns E2E/config except smoke and first-run. Requires pending-byte invariants, six flows, three green runs under 90 seconds each, gate inclusion.
- `playwright.config.ts:3–19`, `package.json:13–16`: one fresh loopback Next server; `SUGGESTION_PROVIDER: "fake"`, no server reuse. Gate already calls E2E. Neither config nor `e2e/smoke.spec.ts:1–15` or `e2e/suggestion-flow.spec.ts:1–257` has a provider-host interceptor. Smoke checks browser errors only on initial load.
- `src/composition/server.ts:8–21` chooses the actual adapter server-side. `src/adapters/outbound/suggestion/claude.ts:49` uses api.anthropic.com; `src/adapters/outbound/suggestion/openrouter.ts:54,85` uses openrouter.ai via fetch. Browser interception cannot see Next's outbound calls. Keep fake selection; distinguish browser guard from server egress proof. Match URL hostnames (domain or dot-delimited subdomain), not string substrings. Record and fail on attempts; abort alone may be absorbed as a UI error.
- `src/adapters/inbound/editor/editor-surface.tsx:36–37,73–111` exposes revision, session and debounced save state. `src/adapters/outbound/document/local-storage.ts:6–9,39–57,61–88`: current pointer is a bare ID; `chiri:document:${id}` is JSON. Wait for `saved` before inspecting or reloading. A per-tab pending checkpoint is not the committed document.

## Architecture / coverage traps
- `e2e/suggestion-flow.spec.ts:29–86`: accept already proves exact pending Markdown, scoped target, domain result and undo. Refine → reject checks history and terminal bytes/revision but not unchanged bytes at both pending turns or that the refined preview actually changed.
- `e2e/suggestion-flow.spec.ts:188–226`: current regenerate follows an edit *in flight*; the subsequent pending edit ends with target deletion. Missing uninterrupted pending edit → disabled Accept → regenerate → Accept, preserving the writer’s intervening edit.
- `e2e/suggestion-flow.spec.ts:228–257`, `src/adapters/outbound/suggestion/fake.ts:158–165`: literal `fail:<tag>` fails on every identical retry. Current loop confirms another failure and mapped request, not recovery or full document bytes. For retry-to-success use one local route override, then let the real fake handle the next valid request.
- `e2e/suggestion-flow.spec.ts:128–160`: reload test intentionally demonstrates adjacent lists reparse differently; unsuitable for exact byte restoration. Use canonical plain paragraphs for that assertion. `src/content/starter.md:1–3` has no deterministic Improve target; reuse setup instead.

Read-only static scout. No runtime, timing, provider network, or secret checks performed.