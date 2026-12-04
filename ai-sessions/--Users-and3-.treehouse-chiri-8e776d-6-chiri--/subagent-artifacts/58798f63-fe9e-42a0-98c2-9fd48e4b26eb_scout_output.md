# Code Context

**Recommendation:** Add `tests/adapters/collaboration-in-memory.test.ts` as a thin registrar: import the fake and invoke the exported suite from `tests/contract/collaboration-transport.ts`. This follows the existing repository pattern and needs no gate configuration or existing test changes. **Hard scope mismatch:** the new registrar is outside ENG-9a’s explicit allowlist. Authorize that one additional file; the owned contract file is not discovered on its own. The base `KANBAN.md` has an umbrella ENG-9 row, not a standalone ENG-9a row.

## Files Retrieved

- `package.json:13–22`, `vitest.config.ts:1–6`, `node_modules/vitest/dist/config.cjs:15` — `gate → check → vitest run`; default discovery requires a `.test` or `.spec` filename.
- `tests/adapters/in-memory.test.ts:1–4`, `tests/contract/document-repository.ts:9–18` — a discovered adapter test invokes an exported, factory-parameterized contract.
- `tests/architecture.test.ts:6–39,100–120` — the architecture check scans `src`, not `tests`. Test code can import the fake directly; domain and application must keep Yjs out.
- `KANBAN.md:804–805`; ENG-8 `report.md:187–196,287–325,454–455,800–920` — lane split, port semantics, fake controls, and network obligations.

## Key Code

`connect` is scoped and returns `events` plus `send`. A first `start` seeds the room; a same-lineage `start` merges; a foreign lineage is rejected. An `update` to an empty room fails with `LineageMismatch({ held: null })`, which means “start it,” not “foreign history” (ENG-8 `report.md:293–306,878–891`). The spike relay incorrectly rejected the second same-lineage `start`; ENG-9b must fix it (`report.md:194`).

## Architecture

Parameterize shared cases on the transport and test-harness controls, not the fake hub itself. The fake’s `hold`/`release` reorder delivery callbacks, and `forget` injects `reconnecting` and `joined` without breaking the connection (`report.md:899–913`). ENG-9b needs equivalent harness controls to run those same cases; fake success does not prove SSE reconnects. Keep real disconnect/reconnect coverage in ENG-9b, and assert eventual events and merged state rather than synchronous delivery or byte-identical Yjs state.

## Start Here

Open `tests/adapters/in-memory.test.ts:1–4` for the registrar pattern. No files were written and no tests or gate were run.