**Clean — DSN-4 team review, round 3, at `3be371b4c4c26b0f47ba46ac702d7e554c30570e`.** The round‑2 contrast blocker is closed. No new blocker or recommendation.

The fix is one declaration on the [existing disconnected-span rule](/Users/and3/.treehouse/chiri-8e776d/4/chiri/src/adapters/inbound/editor/editor-surface.module.css#L133): `--proof-wash: inherit`. Over prose, [native selection]([MASKED-PATH] The selector excludes `connected` and `separate`, leaving the [connected overlap treatment](/Users/and3/.treehouse/chiri-8e776d/4/chiri/src/design/base.css#L76-L82) unchanged.

The [two-context test](/Users/and3/.treehouse/chiri-8e776d/4/chiri/e2e/presence.spec.ts#L114-L158) is sufficient for this regression. B selects “We”; A selects the containing passage with real keys. The test compares computed `::selection` backgrounds on the retained span and its parent in **both** reconnecting and offline. It [failed before the fix]([MASKED-PATH]

[Recorded counts]([MASKED-PATH]

Read-only; nothing rerun. The disconnect test exercises prose; proof-mark preservation was checked against the CSS cascade.