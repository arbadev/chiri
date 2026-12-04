CLEAN

## Summary
`e2e/markdown-io.spec.ts:11–15,24–32` polls exact persisted Markdown before returning or snapshotting. Reload still checks shape, record, and revision.

## Strengths
[S1] Line 120 pins `!\[Map\](map.png)`. Copy (124–133), context-only (181–187), accept (214), and undo (244) storage reads are covered.

## Weaknesses
None.

## Questions for Authors
None.

## Verdict
High confidence: no fixed waits, weakened assertions, or product changes.

## Revision Plan
None.

## Inline Annotations
> `await expectStored(page, markdown);`

[S1] Stale “saved” cannot satisfy this check.

## Sources
Scoped diff only.