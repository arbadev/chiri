# Code Context

## Start Here
`KANBAN.md` (lines 339–356): PRD-1 owns only the starter and first-run spec, but explicitly requires round-trip fixture coverage. Limit any ownership exception to fixture registration; no onboarding UI or README change.

## Files Retrieved / Key Code
- `src/content/starter.md` (lines 1–3) is a placeholder. Keep instructions within the first six lines, total ≤25 lines, with heading, wordy paragraph and list. `src/adapters/outbound/suggestion/fake.ts` (lines 11–14, 52–54, 75–95) recognizes specific wording: e.g. “utilize” → “use”. Put a recognized edit in the **paragraph the instructions identify**, not just somewhere in the document.
- `tests/adapters/editor/round-trip.test.ts` (lines 11–39) explicitly enumerates fixture names and expected top-level node types; both test loops read `tests/fixtures/markdown/${name}.md`. Adding a file alone tests nothing. Register the real starter (e.g. fixture symlink) and its actual node sequence; avoid a duplicate that can drift.
- `e2e/suggestion-flow.spec.ts` (lines 9–16, 60–65) replaces starter content with `setContent` and locates controls by test ID. Do not reuse that setup for first-run evidence. Navigate fresh, wait for readiness, follow visible starter text and controls, and assert a visible tracked suggestion, not just hidden editor state, within 60 s. `playwright.config.ts` (lines 11–19) already isolates the server and selects fake.

## Architecture
`src/app/page.tsx` (lines 7–10) already reads the shipped Markdown → `src/composition/browser.ts` (lines 10–18) opens current document → `src/application/documents.ts` (lines 6–10) supplies starter for creation. No persistence or composition changes needed; an existing browser document is not a first-run fixture.

Static inspection only; no tests, environment files or API calls. A scripted browser path establishes the time bound, not independent human discoverability.
