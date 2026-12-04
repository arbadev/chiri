# Code Context

## Start Here

`src/adapters/inbound/editor/suggestion/decorations.ts:123–156`, inside `words()`. **The bug is placement, not content.** At `6c1e2a0`, focused starter Shorten strikes `s in small paper bag` instead of ` in small paper bags`. Reversing the proposal inserts the same misplaced text. The opposite shift is also needed: `A small steel shelf` → `A steel shelf` strikes `mall s` instead of `small `.

## Key Code

After the existing shared-space trim, adjust **only pure insertions or deletions**. Shift all four endpoints together. Moving one UTF-16 unit right requires nonempty `shared(fromA, fromB)`; moving left requires `shared(toA - 1, toB - 1)`. These compare marked ProseMirror slices, not just characters. Bound the search by the preceding placed range, next change and textblock edges on both sides.

Prefer the nearest equivalent placement that cuts fewer words. Keep the existing placement on ties, preserve the sentence-terminal/closing-quote preference, then run the existing grapheme expansion and merge. Don’t widen a no-space edit to manufacture a word boundary: `seedling` → `seeding` should still strike just `l`.

## Files Retrieved

- `tests/adapters/editor/suggestion.test.ts:27–84` covers formatted insertions, document immutability, emoji/ZWJ/combining marks, shared spaces and quoted sentence endings. Add exact deletion/insertion assertions in both shift directions here.
- `tests/adapters/editor/suggestion.test.ts:86–141` covers lists, repeated/moved blocks and a **1,000**-paragraph `<32 * count` comparison guard. No explicit 1,300-item case was found in `tests/` or `e2e/`. An in-memory fixture of 1,300 `- small set` → `- set` items fits the target limit (15,599 characters): the base produced 1,300 `mall s` deletions with 5,216 `Node.eq` calls.
- `e2e/first-run.spec.ts:14–55` removes `<del>` before comparing preview text, so it cannot detect this bug. After selected-route “shorter”, assert the deletion’s raw `textContent`, including its leading space. Keep both routes’ Accept/Undo assertions.
- `tests/adapters/suggestion/starter.test.ts:23–39` already specifies the intended removal, ` in small paper bags`. No fake change is needed.

## Architecture

`src/adapters/inbound/editor/suggestion/decorations.ts:158–184` calls `words()` for both document-coordinate inline edits and block-local edits with `pos + 1`. Keep the fix there. `src/adapters/inbound/editor/suggestion/flow.ts:74–86,133–155` draws the decorations but accepts the parsed fragment independently; neither accept nor stale mapping needs to change.