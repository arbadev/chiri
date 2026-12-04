# Code Context

## Files retrieved / start here
Start at `src/adapters/inbound/editor/editor-surface.tsx:51-118`: `saved` is the last acknowledged document, not necessarily what the user sees. `flush()` returns early if another write is active; awaiting it is not a save barrier. Before Submit/Regenerate, obtain a consistent current Markdown/revision pair. Keep one serialized writer; preserve conflict blocking, dirty-draft recovery, and pagehide/visibility/destroy checkpoints. Do not clear a newer draft when an older write completes.

## Key code and architecture
- `src/adapters/inbound/editor/markdown/blocks.ts:13-35`, `SPEC.md:393-398`: keep request Markdown offsets immutable. Separately map the target's editor positions through each content transaction, including during generation/refinement and failures. Regenerate from surviving mapped blocks, not the current selection, an old index, or a search for matching text. If all target blocks disappear, dismiss with notice rather than selecting the neighbour. `blockRange` is half-open; a lone empty block has no request range.
- `src/domain/session.ts:32-74`, `src/domain/document.ts:5-12`: dispatch `documentChanged` immediately for content edits, not selection or decoration changes. `received` checks document ID, revision and original slice: using the last saved document can miss an unsaved edit outside the target. Retain request-ID gating and stale previous suggestions on failed/cancelled refinement.
- `KANBAN.md:301-312`, `src/application/documents.ts:16-29`, `SPEC.md:395-398`: preview the parser-normalized replacement without changing the document. Accept in one isolated undoable transaction with one persisted revision; do not independently run `acceptSuggestion` and the editor's `recordEdit` autosave. Reject and preview must not write. Check immediate Undo before the debounce expires: coalescing could erase the accepted revision entirely.

Read-only inspection at `07b218f3`; no runtime validation or repository edits.
