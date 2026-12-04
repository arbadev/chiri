**Yes.** `README.md:27` now correctly says Ctrl/⌘ K targets the block containing the cursor. Inside a list or quote, that means the **outermost top-level block**, not the inner paragraph.

`SPEC.md:412` states that rule. `src/adapters/inbound/editor/markdown/blocks.ts:14–44` enumerates direct document children and returns the containing block’s full range for a cursor. `src/adapters/inbound/editor/suggestion/focus.ts:14–18` adds no narrower focus for a collapsed selection.

**No command changed.** Both versions use Ctrl/⌘ K; only the target description changed. Nothing was run or written.