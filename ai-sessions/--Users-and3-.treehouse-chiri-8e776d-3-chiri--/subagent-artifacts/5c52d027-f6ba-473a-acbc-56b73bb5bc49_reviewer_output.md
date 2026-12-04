## Structured review — FIX

- **[W1] P1 — Accept can report success without saving.** On `mixed.md`, replace the quote with `- Write down the details.` The accepted Markdown contains `details.\n\n- Paper`; reopening merges the lists and produces `details.\n- Paper`. I reproduced both byte strings with the installed parser. `editor-surface.tsx:60,72,97–102,119–126` leaves the reopened editor clean, so the next request uses a projected revision one ahead of storage. Accept validates against that projection, dispatches the replacement and closes the bar, but `acceptSuggestion(saved, suggestion)` fails `StaleSuggestion`. Reconcile the reopened Markdown with storage before issuing requests. Test accept → reload → accept against the stored revision.
- **[W2] P1 — “Demo mode” can label a live provider.** `src/app/page.tsx:6–8` has no request-time rendering boundary; the production page can be prerendered with the default `fake`. `src/composition/server.ts:17–19` selects the POST provider per request. Starting that build with Claude configured therefore leaves the demo badge on a page that sends text to Claude. Read the badge at request time.
- **[W3] P2 — The preview splits emoji.** For the fixture heading `Field notes 📖` → `Field notes 📚`, `diffDecorations` emitted deletion `\udcd6` and insertion `\udcda`: neither is a complete character. Accept inserts 📚, unlike the preview. Expand diff boundaries to whole characters.
- **[W4] P2 — Tab toward Retry can edit the document.** Requests return focus to the editor (`flow.ts:116`). After a failure on the second list item, `controls.tsx:23` lets Tab through to StarterKit’s `sinkListItem`: it indents the item instead of focusing Retry. Route Tab from the editor to the failed/stale actions before the list keymap.
- **[W5] P2 — An appended bullet marks unchanged items deleted.** Appending `- Eraser` to the `mixed.md` list emitted one `delete-block` covering “Paper” and “A pencil” and an insertion repeating both. Narrow the structural fallback to changed list items.

## Inline annotations

- **W1:** `commit(acceptSuggestion(saved, suggestion));` uses a different base from the precheck.
- **W3/W5:** `simplifyChanges(changes.changes, proposed.doc)` / `original.child(i).nodeSize` produced the ranges above.

**Sources:** [Next.js runtime environment variables](https://nextjs.org/docs/app/guides/environment-variables#runtime-environment-variables).