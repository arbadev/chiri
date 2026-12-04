# Code Context

Both fixes belong in the preview renderer. Neither needs a new diff engine nor a change to the Markdown, link policy, or Accept transaction.

## Files Retrieved

Paths below are relative to `/Users/and3/.treehouse/chiri-8e776d/1/chiri`.

1. `SPEC.md:400-409` — §4.9: pending changes are decorations over an unchanged document; Accept replaces the target with the parsed proposal in one transaction.
2. `src/adapters/inbound/editor/suggestion/decorations.ts:9-36,98-149` — mark-aware token encoder, shared insertion widget, grapheme adjustment, word/block render paths. `src/adapters/inbound/editor/suggestion/flow.ts:34-46,72-84,136-145` — live and mapped diffs; cache of the exact `Fragment` for Accept.
3. `src/adapters/inbound/editor/markdown/extensions.ts:27-40` — existing URI validation and `openOnClick: false`. `src/content/starter.md:6` and `src/adapters/outbound/suggestion/fake.ts:8-14,76-98` — reported Improve/Shorter inputs.
4. `tests/adapters/editor/suggestion.test.ts:19-20,27-80` — literal decoration ranges and rich fragments; tests already protect one-sided `"very "`, format-only edits and graphemes. `e2e/core-flow.spec.ts:85-97` currently checks only that the shorter deletion contains “Bring”; `e2e/suggestion-flow.spec.ts:89-127` tests mocked rich inline and block previews through Accept.
5. Validation evidence: `/Users/and3/.firstmate-projects/8e776d9a503bd6e79c15f04a833fac9f38923fc13bc3990d8569e2592a32477b/data/chiri-val-fable/report.md:216-222,323-329` (#20 and #33).

## Key Code

**#33 — normalize decoration bounds, not the replacement.** `words(before, after, offset, edits)` already owns mutable copies of simplified, grapheme-expanded/merged ranges. Just before emitting `Decoration.inline` and `insertion(offset + toA, after.slice(fromB, toB).content)`:

- At each two-sided range's start and end, trim only *paired, identical whitespace*, advancing both starts or retreating both ends by the same PM width. Require equal text **and marks** and whole grapheme boundaries. Stop when either side is empty. Don't `.trim()` two strings independently: a one-sided space, tab vs space, or changed formatting is an edit. The widget must use the adjusted `toA` so the unchanged source space appears exactly once.
- For a one-sided deletion, the unchanged suffix may start **outside** the deletion. Compare the deleted head with the immediately following unchanged run. If they match contiguously through a sentence-ending `.`, `!` or `?`, keep that earliest terminator: advance **all four endpoints** by the matched width. An insertion is the mirror image (compare the inserted head). Require equal marked text over the moved run; don't skip mismatches, cross the next change/inline parent, split a grapheme, or rotate an ordinary repeated letter without a sentence ending. Work in PM positions; do not index flattened Markdown or treat hard breaks as text spaces.
- Pinned-engine probe, plain starter paragraph: Improve produced `"are able to make use of "` → `"can use "`. Shorter produced A `[74,194)`, B `[58,58)`: `". A number … your own"` → empty, with `.` surviving just beyond both ends. Correct bounds are `[75,195)` / `[59,59)`: keep `spring.` and delete `" A number … your own."`. In the existing maps/compass case the shared run is **`s.`**, not just `.`: raw deletion `"s. Bring a compas"` should be `" Bring a compass."`. Checking only the first character for a dot misses it.

**#20 — remove navigation from the detached widget DOM.** In `insertion`, immediately after `serializeFragment(content, {}, ins)`, remove the `href` **attribute** of every `ins.querySelectorAll('a[href]')` descendant. This one site covers inline and block insertions, including nested formatting. Leave the label, marks, `<ins>` accessibility attributes, document links and `content` intact. An empty `href` is still a link; CSS `pointer-events` alone doesn't disable keyboard activation. Tiptap's `openOnClick` controls its click handler, not the native hyperlink serialized into this noneditable widget.

## Architecture

`connectSuggestion` parses once → `diffDecorations` builds a proposed transform on a copy → `words` emits view-only ranges and `insertion` renders the fragment → Accept uses the *cached fragment*, never the widget DOM. Keep both normalizations at their respective rendering stages; leave the fake, structural sibling alignment, overlay mapping and persistence alone.

**APIs to consult.** `package-lock.json:1972-1973,2125-2126,6391-6392,6466-6467,6510-6511,6519-6520`: Tiptap Link/PM **3.35.1**, changeset **2.4.6**, model **1.25.13**, transform **1.12.7**, view **1.44.0**. The installed `node_modules/prosemirror-changeset/src/diff.ts:93-106` pins an equal suffix before computing the interior diff; `node_modules/prosemirror-changeset/src/simplify.ts:47-66,69-106` groups/expands word changes but doesn't select sentence anchors. For mark-aware text bounds see `node_modules/prosemirror-model/src/resolvedpos.ts:95-116` (`nodeBefore`/`nodeAfter`) and `node_modules/prosemirror-model/src/node.ts:118-133,157-168` (`sameMarkup`, `slice`). For links see `node_modules/prosemirror-model/src/to_dom.ts:40-74` (`DOMSerializer.serializeFragment`) and `node_modules/@tiptap/extension-link/src/link.ts:255-268,346-360` (native anchor, default `_blank`). Implementation lookup per `SPEC.md:585-597`: Context7 `/ueberdosis/tiptap-docs`; this scout used local pinned sources only.

**Regression tests to add, not run:**
- Unit: starter Improve and original → shortened first sentence **with the earlier wording change**; without that change the diff may already preserve the first full stop. Assert exact `doc.textBetween(del.from, del.to)`, inserted fragment text and widget position, not trimmed strings. Include maps/compass (`s.`); retain a one-sided separator and differently marked equal characters. Existing grapheme/structural cases must stay green.
- Playwright: use the existing mocked rich-proposal flow with a same-page fragment URL such as `[route](#route)`. Pending: label readable, no `ins a[href]` or accessible link there, original Markdown unchanged; clicking the label leaves both the page URL and tab count unchanged. After Accept the real `route` link **has** `href="#route"` and is in saved Markdown. This catches both an active preview link and accidentally stripping the proposal's mark.

## Start Here

Open `src/adapters/inbound/editor/suggestion/decorations.ts:98-119` for #33 and `src/adapters/inbound/editor/suggestion/decorations.ts:17-27` for #20. No source edits or browser runs were made. The suggested punctuation rule deliberately leaves ambiguous mixed replacements or nonmatching suffixes alone; it is not a general sentence tokenizer.
