# Code Context

## Files Retrieved / Start Here
- `src/adapters/inbound/editor/markdown/extensions.ts:1-7` is the shared policy entry: StarterKit Link has `markdownLinks: true, openOnClick: false`; Markdown is a separate extension. Tiptap dependencies are pinned at 3.35.1 (`package.json:22-25`).

## Key Code: where shouldAutoLink applies
- `node_modules/@tiptap/extension-link/src/helpers/autolink.ts:164-190` and `node_modules/@tiptap/extension-link/src/link.ts:450-495,516-529`: automatic typing and ordinary plain URL paste filter **link.value** (visible text), not normalized `link.href`. Guard the visible candidate if distinguishing explicit schemes from inferred ones. `autolink: false` alone does not turn off paste rules. Replacing the default predicate also replaces its IP/hostname checks (`node_modules/@tiptap/extension-link/src/link.ts:268-292`).
- `node_modules/@tiptap/extension-link/src/helpers/pasteHandler.ts:19-50`: URL pasted over nonempty selection has a separate path: exact whole slice text, same predicate, then `commands.setMark` directly. No `isAllowedUri` check in this handler. A rejected match returns false (ordinary paste may replace selection); test the resulting mark, not just whether the handler consumed the event.
- Explicit `[label](href)` is different: `node_modules/@tiptap/extension-link/src/link.ts:435-446,484-496` passes `isAllowedUri`, **not** `shouldAutoLink`; `node_modules/@tiptap/extension-link/src/helpers/markdownLink.ts:138-164,171-202` gives valid explicit Markdown precedence over overlapping plain URLs. Rich HTML `<a>` is also separately validated (`node_modules/@tiptap/extension-link/src/link.ts:326-359`). Avoid tightening the global URI validator merely to suppress automatic links.

## Architecture: saved Markdown is not a paste
- `src/adapters/inbound/editor/editor-surface.tsx:56-63` reopens saved/draft bytes via `setContent(..., { contentType: 'markdown' })`; suggestions parse separately in `src/adapters/inbound/editor/suggestion/flow.ts:77-83`. `node_modules/@tiptap/markdown/src/MarkdownManager.ts:383-405` lexes with Marked; its `autolink` and `url` tokenizers can emit Link tokens (`node_modules/marked/lib/marked.d.ts:374-375`). `node_modules/@tiptap/extension-link/src/link.ts:364-377` applies token.href without either predicate, serializes as `[text](href)`. A typing-only fix cannot guarantee identical behavior after reload. Do not globally strip marks by href: explicit links may share the same href. Check lexer results for the exact disputed literals before adding parser policy.

## Minimal testing hooks
- `tests/adapters/editor/round-trip.test.ts:8-36`: production extensions + MarkdownManager, no browser needed. Assert expected marks and first-pass canonical bytes, then reparse; stability alone misses an unwanted first-pass link. Pair bare candidates with explicit syntax, angle autolinks and inline code controls.
- `e2e/suggestion-flow.spec.ts:9-25,128-140`: existing editor locator, canonical serializer and reload pattern. Suggested later interaction coverage: type through a word boundary, plain-text paste at caret and over selection, mixed explicit Markdown/plain paste; inspect anchors and saved bytes separately. `setContent` is a parser test, not a typing or paste simulation.

Static inspection only; no runtime behavior or browser checks executed.