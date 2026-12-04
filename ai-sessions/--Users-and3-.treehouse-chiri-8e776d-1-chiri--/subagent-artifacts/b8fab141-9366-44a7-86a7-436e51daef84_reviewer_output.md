## Summary
**W1 is resolved for ordinary, whitespace-terminated email and FTP.** One predicate-fixable mismatch remains.

## Strengths
- [S1] `e2e/editor-polish.spec.ts:41–66` compares raw Markdown with typed and pasted text. It checks the exact anchor list, including that `here.In` stays plain; exact saved Markdown, including FTP and `mailto:` destinations; and the entire stored record, including revision, after reopening.

## Weaknesses
- [W2] **Minor:** `src/adapters/inbound/editor/markdown/extensions.ts:9–10` accepts `www.école.fr` and `http://例子.com`. An in-memory probe using the project’s extensions confirmed that linkify discovers both whole tokens and the predicate accepts them, but the Markdown parser produces unmarked text for both.

## Questions for Authors
None.

## Verdict
High confidence in the common-form fix. W2 concerns raw-import versus entry parity, not evidence of another reopen revision bump.

## Revision Plan
Require Marked’s initial ASCII host character (`[A-Za-z0-9-]`) after the URL scheme or lowercase `www.`; add one Unicode-host plain-text fixture. No discovery, mark-boundary, or parser change is needed.

## Inline Annotations
> `text.startsWith("www.")`

**[W2]** This checks the prefix but not the character immediately after it.

## Sources
[Marked 17.0.6 URL rule](https://github.com/markedjs/marked/blob/v17.0.6/src/rules.ts#L454-L457)