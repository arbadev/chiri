## Summary
The diff meets the live-editing criteria. One persistence issue remains: a bare email address or FTP URL that stays plain during typing or paste becomes a link when the writer reopens the document.

## Strengths
- The nonempty-selection check applies only to the floating Ask button. Both keyboard paths still use the unchanged `flow.ask()` and block-target calculation.
- Pinned Tiptap Link 3.35.1 passes the **original matched text**, not a normalized URL, to `shouldAutoLink` for typing, ordinary paste and paste over a selection. Explicit Markdown links use a separate rule.
- Both inputs inherit the native `maxLength` from the domain’s 500-character limit. The six-file diff adds three test scenarios, changes one old scenario by one setup action, updates the docs and leaves configuration untouched.

## Weaknesses
- **[W1] MAJOR — `src/adapters/inbound/editor/markdown/extensions.ts:7-9`:** The Link predicate does not govern Markdown parsing on reopen. Using the project’s configured `MarkdownManager`, I serialized an unmarked text node, then parsed and serialized its saved bytes. `Contact name@example.com or ftp://host.com, not here.In` became `Contact [name@example.com](mailto:name@example.com) or [ftp://host.com](ftp://host.com), not here.In`. `editor-surface.tsx:60-63,117` treats that difference as an edit and flushes it without writer input.

## Questions for Authors
None; the distinction is between live editing, which passes inspection, and persisted behavior, which does not.

## Verdict
Address W1 before claiming that saved documents retain only intentional links. Confidence: high in the parser result; I did not independently run the browser or gate.

## Revision Plan
Add bare email and FTP examples to the existing new type/paste scenarios. After reload, assert that they are still plain and that stored Markdown and revision are unchanged. Align implicit Markdown parsing with the allowlist while preserving explicit links such as `[archive](ftp://host.com)`.

## Inline Annotations
> `await expect(editor.getByRole("link", { name: "notes", exact: true })).toHaveAttribute("href", "https://five.com");`

**[W1] `e2e/editor-polish.spec.ts:61`:** This establishes that an explicit link survives reload, not that rejected automatic links stay plain. The latter assertion would catch the demonstrated rewrite.

## Sources
Pinned sources inspected locally: [Tiptap Link 3.35.1](https://unpkg.com/@tiptap/extension-link@3.35.1/src/link.ts), [selection paste handler](https://unpkg.com/@tiptap/extension-link@3.35.1/src/helpers/pasteHandler.ts), [MarkdownManager 3.35.1](https://unpkg.com/@tiptap/markdown@3.35.1/src/MarkdownManager.ts).