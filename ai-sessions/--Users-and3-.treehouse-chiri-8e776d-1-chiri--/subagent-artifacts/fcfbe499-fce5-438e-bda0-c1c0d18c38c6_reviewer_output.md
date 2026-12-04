## Structured review
**W2 confirmed fixed.** Both the scheme and `www.` branches now require an ASCII letter, digit, or hyphen immediately after the prefix, matching the pinned Lexer’s host-initial rule.

## Inline annotations
> `await expect(links).toHaveText(["Read me", ...parsed, ...parsed]);`

Neither expected list includes `www.école.fr`. The typing and paste tests also require it to remain literal in saved Markdown and absent from links after reload. Unicode-initial scheme URLs are covered by the guard but not directly by this fixture.

## Sources
[Guard](src/adapters/inbound/editor/markdown/extensions.ts) · [Tests](e2e/editor-polish.spec.ts)