## Structured review

**Blockers remain.** The editor’s own parser and ProseMirror transactions reproduce these failures without a browser:

| ID | Location | Reproduction and impact |
|---|---|---|
| W1 | `src/adapters/inbound/editor/editor-surface.tsx:50–58` | Paste `Score = * 5 * 7`. Loading preserves both multiplication signs; pasting deletes them and italicizes ` 5 `. Separately, pasting `We use **amy**@example.com\n\nThanks.` adds a `mailto:` link absent on load. The fallback runs a second Markdown interpretation; the handled branch still permits autolinking. |
| W2 | `src/adapters/inbound/editor/editor-surface.tsx:50` | Paste `1. Alpha\n2. Beta` midway through a fenced code block. Returning `false` lets the ordered-list plugin split the fence into **code / list / code** instead of inserting literal text. |
| W3 | `src/adapters/inbound/editor/markdown/blocks.ts:18–20` | Accept `1. Start\n\n[split]: /notes\n\n7. End`. The preview and accepted document have two ordered lists starting at 1 and 7. Saved Markdown drops the separator; reload produces one list numbered 1 and 2 and triggers another save. |
| W4 | `src/adapters/inbound/editor/markdown/extensions.ts:13–16` | Delete only the first paragraph of `We utilize maps.\n\nKeep.\n\n- A\n\n* B`. The untouched `* B` becomes `+ B`, and the domain patch extends through that unrelated marker. Marker choice depends on absolute block index. The independent serializer in `e2e/suggestion-flow.spec.ts:18–20,125` masks this. |
| W5 | `src/adapters/inbound/editor/suggestion/flow.ts:73–80,142–149` | The existing `joining both list edges` fixture previews **1. Middle** but accepts **4. Middle** and renumbers the following item to 5. Conversely, proposing `- B` for the second list in `- A\n\n* B` gives **no decorations**, yet Accept advances the revision with identical bytes and nodes. Preview and no-change detection need the same context as Accept. |
| W6 | `src/adapters/inbound/editor/editor-surface.tsx:61` | Copy the last two items of `3. Three\n4. Four\n5. Five`. Plain Markdown says `3. Four\n4. Five`; the selected item offset is lost. The partial-copy test selects only paragraph text. |
| W7 | `src/adapters/inbound/editor/suggestion/decorations.ts:115–119` | Shorten `She said, “We utilize local maps.” Then she added, “Bring a compass.”` to the first sentence with `use`. The deletion starts at the **kept closing quote** and ends before the deleted sentence’s closing quote. Assert all decoration ranges, not just `.toContain` on one deletion. |

## Inline annotations

- `“parsed.textContent === text) return false;”` **[W1–W2]** Declining paste does not mean literal insertion; another installed handler can consume it.
- `“const marker = ctx.index % 2 ? "*" : "+";”` **[W4]** Choose markers within the adjacent-list run, not by document position.
- `“if (replacement === raw.original)”` **[W5]** This compares standalone serialization with context-dependent bytes.

## Sources

[Clipboard dispatch](file://[MASKED-PATH]