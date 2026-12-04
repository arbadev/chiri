# Code Context

ENG-H1 · `fm/chiri-eng-h1` · baseline `7fed06b97366de98cb2e100a06a88220693da95e`. Static review found **two ways the saved Markdown can disagree with the preview, plus one way a legal code block can disappear on first parse**. These are document-integrity findings, not demonstrated script execution.

## Files Retrieved

1. `SPEC.md:397–405`, `KANBAN.md:247–264,304–308` — preserve block structure, exact target slices, preview and one-step Accept.
2. `src/adapters/inbound/editor/markdown/extensions.ts:1–14`, `src/adapters/inbound/editor/markdown/blocks.ts:11–34` — stock StarterKit/Markdown; each block string is `manager.serialize(node.toJSON())`. Lengths supply UTF-16 offsets; one blank line joins blocks.
3. `src/adapters/inbound/editor/editor-surface.tsx:57–71,94–104,114–129`, `src/adapters/inbound/editor/suggestion/flow.ts:24–45,75–89,125–133` — load/save, replacement normalization, diff and commit.
4. `tests/adapters/editor/round-trip.test.ts:9–50`, `tests/fixtures/markdown/code-blocks.md:1–5`, `tests/fixtures/markdown/headings.md:1–5`, `tests/adapters/editor/suggestion.test.ts:19–45` — existing baseline assertions cover ordinary fences, genuine headings and formatted replacements, not these cases.

## Key Code

| Case | Evidence and writer impact | Smallest scoped correction |
|---|---|---|
| **Fenced example breaks on reload** | `node_modules/@tiptap/extension-code-block/src/code-block.ts:163–192` accepts backtick/tilde fences, but always emits exactly three backticks around the verbatim body. A Markdown tutorial under a longer outer fence can contain a line of three backticks: canonical output closes the block inside the example. The parsed preview can still be one code block; saved bytes need not reopen as one. | In the code-block Markdown renderer choose an outer fence of at least three, longer than any run of its marker in the body. Preserve the body, blank lines and info string; use a tilde fence when the info string contains a backtick. No global rewrite of code text. |
| **Literal heading becomes a real heading** | `node_modules/@tiptap/markdown/src/MarkdownManager.ts:761–773,1191–1214` consumes the escape in `\# Notes` and does not re-escape `#`. `node_modules/@tiptap/extension-paragraph/src/paragraph.ts:100–121` emits the children unchanged. Thus a paragraph and an H1 both serialize as `# Notes`; reload changes the block type. A suggestion to turn the real heading into that literal paragraph can also be incorrectly dismissed as “No change” at `src/adapters/inbound/editor/suggestion/flow.ts:80–85`. | In the paragraph renderer, escape the first literal `#` of an ATX opener at a paragraph line start (including eligible indentation). Leave actual heading syntax, code and ordinary mid-line hashes alone. Apply at the node, not to the assembled document, so nested paragraphs benefit. |
| **Indented fence can vanish before preview** | Marked accepts 0–3 leading spaces and retains them in the code token’s `raw` (`node_modules/marked/lib/marked.esm.js:13–17`). `node_modules/@tiptap/extension-code-block/src/code-block.ts:165–178` tests `startsWith` at column zero and returns `[]` for a space-indented fenced token. No fallback preserves it (`node_modules/@tiptap/markdown/src/MarkdownManager.ts:500–530,972–981`). An open can consequently persist the omission without typing; a replacement containing only that block can become the empty-block fallback. | In the same code-block extension, recognize the lexer's permitted opening indentation while retaining its parsed text, language and existing indented-code handling. Do not trim the body or saved document. |

## Architecture

Accept intentionally dispatches the **cached preview fragment**, not reparsed bytes. Its final check compares two strings produced using the same serializer, not the reloaded tree (`src/adapters/inbound/editor/suggestion/flow.ts:80–86,125–133`; `src/adapters/inbound/editor/editor-surface.tsx:121–128`). Reopening parses the saved Markdown and flushes changed canonical bytes (`src/adapters/inbound/editor/editor-surface.tsx:61–64,94–102,118`). Fix representation at the shared editor boundary, not in the domain splice, storage, fake provider or Accept.

**Rendering boundaries / dismissals:**
- Insertions use schema `DOMSerializer.serializeFragment` into an `<ins>`; rationale and title are React text (`src/adapters/inbound/editor/suggestion/decorations.ts:17–26`, `src/adapters/inbound/editor/suggestion/controls.tsx:59–62,69–75`, `src/adapters/inbound/editor/editor-surface.tsx:139–152`). No application raw-HTML sink found here. Recognized Markdown HTML is parsed through browser DOM and schema rules; the Node fallback is literal text, so Node round-trip tests do **not** establish browser HTML safety (`node_modules/@tiptap/markdown/src/MarkdownManager.ts:994–1026`).
- `shouldAutoLink` is not a sanitizer. Link’s own HTML renderer validates the URI; its Markdown reader/writer carries href data (`node_modules/@tiptap/extension-link/src/link.ts:322–376`). Do not infer that stored Markdown is sanitized for other renderers.
- Adjacent-list merging is already documented and tested (`e2e/suggestion-flow.spec.ts:111–143`); it is not the same defect and is a reason not to reparse on Accept.

## Start Here

`src/adapters/inbound/editor/markdown/extensions.ts:4–14`: substitute narrow node-extension overrides for the stock registrations; keep `markdownBlocks`, its separator/offset calculation and downstream callers. Preserve the inherited empty-paragraph behavior. No new Markdown parser or storage migration.

**Benign fixtures to add, not run here:** (1) a four-backtick or tilde `md` fence surrounding a standalone triple-backtick line and `# Example`, followed by a normal paragraph; (2) `\# Notes` alongside a genuine `# Notes` and the same literal in a blockquote; (3) a two-space-indented `ts` fence containing `const n = 1;`. Assert the *first* parsed tree has the expected types, text, language and neighbors, then assert reparsing production canonical Markdown gives that same tree and stable target slices. For replacements, compare the post-Accept/reloaded tree with the preview, including a real-heading-to-literal-paragraph proposal. Byte equality alone misses the collision.

No review inputs were executed, no repository files were changed, and no browser, gate, network or provider was used. Already-ambiguous bytes cannot distinguish a formerly literal paragraph from a genuine heading; do not guess during recovery.
