# Code Context

**Recommendation:** Send the selected **plain text**; draw the selected **ProseMirror range** with a sibling inline-decoration plugin. Keep the existing Markdown block target for the request, diff, stale check and commit. The concurrent worktree already follows this design. No browser-highlight fallback or editor rewrite is needed.

## Files Retrieved

Paths are relative to `/Users/and3/.treehouse/chiri-8e776d/2/chiri`.

1. `KANBAN.md:488–493`; `SPEC.md:67–77,125–131,286–288,365,405–410` — advisory partial selection; whole-block edit, stale and undo invariants.
2. `src/adapters/inbound/editor/suggestion/flow.ts:26–38,49–69,90–96,110–129`; `src/adapters/inbound/editor/suggestion/focus.ts:6–27` — Ask capture, decoration, POST handoff. Shortcut and button share `ask()` before prompt autofocus (`src/adapters/inbound/editor/suggestion/controls.tsx:18–25,32–46`).
3. `src/adapters/inbound/editor/markdown/blocks.ts:14–40`; `src/adapters/inbound/editor/suggestion/decorations.ts:98–116,147–200` — block-string offsets, target widening, tracked changes and soft mark; **leave alone**.
4. `src/design/base.css:42–48`; `src/design/tokens.css:5–19,57–71`; `e2e/selection-focus.spec.ts:5–46`; `e2e/suggestion-flow.spec.ts:19–59` — theme styling, starter proof and canonical-byte/revision/undo assertions.

## Key Code

`selectionTarget()` returns `target` (canonical Markdown offsets) and `range` (the same whole blocks in PM coordinates). At Ask, intersect the raw selection with **`range`**: touching an adjacent block’s empty structural tokens does not select its text. Extract selected and whole-target text the same way:

```ts
doc.textBetween(from, to, "\n", node => node.type.name === "hardBreak" ? "\n" : "")
```

Omit a cursor, empty text or text equal to the whole target’s plain text. Keep whitespace and formatted labels; never trim, search the Markdown for the quote, or convert PM positions to Markdown offsets. Installed behavior: `node_modules/prosemirror-model/src/fragment.ts:54–68`. Optional wire bound: `src/domain/request.ts:6–18`.

## Architecture

Capture once. Session attempts retain that string, even if submit flushes and refreshes the block target (`src/domain/session.ts:33–48,50–68`; `src/adapters/inbound/editor/suggestion/flow.ts:110–129`). The plugin alone tracks the exact occurrence with `Decoration.inline(from, to, { "data-selection-focus": "" })`, maps it through transactions and clears it on idle. Unlike a native selection or DOM Range, it survives prompt focus and redraws with the diff. No new dependency or persistent editor mark.

Keep the existing 2px solid `--accent` bottom border versus the soft target’s 1px dotted border. No new foreground, fill or `text-decoration`: `<del>` retains its strike and `<ins>` its underline. Accent/target token contrast is **6.86:1 light, 5.89:1 dark** (static calculation, not visual proof).

**One exactness risk:** `src/adapters/inbound/editor/suggestion/focus.ts:19–26` maps geometry without checking the selected words. Replace all of a focused word while prompting: PM maps the boundaries around the new word, while the request correctly retains the old one (`node_modules/prosemirror-transform/src/map.ts:98–113`; `node_modules/prosemirror-view/src/decoration.ts:69–79`). Suppress the mark when its mapped text differs rather than marking the replacement or another occurrence. Do not discard the advisory string or change stale/diff.

## Browser proof

- `e2e/selection-focus.spec.ts:5–46` specifies both media schemes, the starter’s second sentence, the full block on POST, scoped replacement, focused DOM text in prompting/pending, cleanup, and no focus for a cursor/whole paragraph. `e2e/suggestion-flow.spec.ts:30–59` independently protects byte-identical pending content, revision and undo.
- Additional case: select **the second** `green pen` in one paragraph, with its `green` bold. Select across the real descendant text nodes (`e2e/select-text.ts:3–10` is deliberately first-match/single-node). Compare first/last marked text-node endpoints via `view.posAtDOM` to the saved PM selection; joining text alone cannot distinguish duplicates. Join all highlighted pieces, not one wrapper: PM splits overlaps (`node_modules/prosemirror-view/src/decoration.ts:566–582,785–812`). Use a local mocked response to reach pending if the fake declines ambiguity. Check solid border plus intact strike/underline in both themes. A separate prompting-time replace of the selected word exercises the exactness risk above.

## Start Here

`src/adapters/inbound/editor/suggestion/focus.ts:6–27` — review one plain-text extractor and one decoration, not block snapping. No repository edits, test runs, servers, provider calls or secret reads. Browser behavior was not executed.
