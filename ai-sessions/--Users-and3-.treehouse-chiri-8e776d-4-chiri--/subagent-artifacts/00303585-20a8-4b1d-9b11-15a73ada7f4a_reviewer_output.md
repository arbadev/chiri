## Summary

**Not clear: reopen ENG-H4.** At `2b88ff8`, reopening a document can remove formatting, turn literal text into a heading, and change saved bytes without an edit. I reproduced these with the pinned Markdown manager, ProseMirror schema and application serializer. The revision consequence follows from the editor’s dirty-on-load check and automatic save; I did not run a browser.

## Strengths

- The supplied logs show all six new browser scenarios failed before the patch, then **463/463 unit and 88/88 browser tests passed**; the secret scan passed. The diff stays within the owned paths.
- Controls passed for ordinary ordered-list soft wraps, literal `- Item` → `\- Item`, real lists, fenced and inline code, and explicit links with `&lt;` in the destination. Standalone modeled `<strong>`, `<em>`, `<br>` and `<a>` retained their semantics in a local DOM-parser check. Deferring optional criterion 5 is justified.

## Weaknesses

| ID | Severity / criterion | Reproduced result |
|---|---|---|
| W1 | **High — 3, 6** | A paragraph containing plain `<kbd `, **bold** `id`, then plain `>K</kbd>` saves as `&lt;kbd **id**&gt;K&lt;/kbd&gt;`. Base reloads the bold mark. HEAD reloads literal asterisks and next saves `\*\*id\*\*`. Inline code and explicit links inside escaped tag text also lose their marks. |
| W2 | **High — 1, 3** | Paste `# Plan\n\n- [x] Start\n\n  <!-- note -->\n\n- [ ] End`. The comment becomes a bare text child of the list item. `doc.check()` throws `Invalid content for node listItem`, so the editor rejects the **whole** Markdown paste and takes its fallback. |
| W3 | **High — 3, 6** | `<p>Press <kbd>K</kbd> and see <img src="diagram.png">.</p>` becomes `Press K and see .` Conversely, put `<p><strong>Next</strong></p>` immediately after a `<details>…</details>` line: HEAD displays that paragraph’s markup literally instead of retaining the bold mark. The first tag decides the fate of the entire HTML block. |
| W4 | **High — 3** | `<!-- first\n\nsecond -->` initially has one paragraph and two hard breaks; reload produces **two paragraphs** and different bytes. A URL on its own line inside a comment becomes a link on reload. Inside `<details>`, a blank line followed by `# North gate` produces a real heading **on paste**, losing the literal `# `. |
| W5 | **Medium — 2** | `- 1. first\n  continued` first saves `- 1\. first\ncontinued`, then reloads as `- 1\. first continued`. Separately, `1. first  \n   continued` keeps its hard break but loses one leading space from the following text on reload. The latter also occurs on base: an unmet criterion, not a new regression. |
| W6 | **Medium — 4, 6** | A JSON paragraph containing `#` + U+00A0 + `Title` was escaped and stable on base. HEAD saves it unescaped, reloads it as a heading and next saves `# Title`. The ASCII-space prefix table misses this regression. |

## Questions for Authors

None needed to reproduce the failures.

## Verdict

**Hold “Done”; confidence 0.95.** The gate establishes that the listed fixtures pass, not that these documents survive reload. The supplied report also still lists council review as pending.

## Revision Plan

Fix W1–W4 first in the shared Markdown hooks. Add each witness to the round-trip tests, asserting schema validity, node equality **and** second-save byte equality. Put the mixed task paste and a previously canonical marked document through the existing browser save/revision check. No clipboard, schema or dependency change is needed.

## Inline Annotations

- **[W1]** `extensions.ts:47` — `return h.createTextNode(decodeHtmlEntities(token.raw!.replace(/\\([\\`*_[\]~])/g, "$1")));` collapses the entire escaped tag to one text node. Suppress accidental URL autolinking without swallowing explicit mark, code or link boundaries.
- **[W2]** `prose.ts:11` — `if (token.type === "html" && unmodeledHtml(token.raw!)) {` also matches block children. Convert only **inline** HTML to escape tokens; leave block HTML to the paragraph-producing handler.
- **[W3–W4]** `extensions.ts:29–30` — `if (!unmodeledHtml(raw)) return [];` and `const lines = raw.split("\n");` use the wrong boundaries. Separate modeled siblings from literal fragments, consume a complete comment/details region across blank lines, and use a representation that reparses with the same breaks and inert text.
- **[W5]** `extensions.ts:51` — `return this.parent!(listItemToken(token), h);` normalizes before the parent re-tokenizes same-line ordered text. Normalize that inline path too; account for the ordered marker’s separator when de-indenting hard-break continuations.
- **[W6]** `prose.ts:42` — `#{1,6}(?:[ \t]|$)` is narrower than the parser and the previous heading guard. Match the parser’s horizontal whitespace for literal prefixes.

## Sources

[Launch brief](file://[MASKED-PATH]