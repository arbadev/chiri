## Summary

**One blocker at `b3bc90d5`: a healthy reconnect can remain stuck behind an edit acknowledgement from the previous connection.** This is a source-traced regression, not an observed test failure. I found no other blocker in the reviewed diff.

## Strengths

- The stored-merge fix distinguishes unseen history, including delete-only updates, from an acknowledgement that needs no transaction. The native probe records the caret moving from 17 to 24 for seven preceding characters, with the next `!` landing after the period.
- The adjacent-cut change retains the twin guards. The roster change removes absent IDs without removing self or equal-clock survivors. The exact-head logs support the reported 4 × 20 repeats, 1,092 unit tests, 409 browser tests, zero scan hits and successful build. No dependency change or test weakening appeared in the diff.

## Weaknesses

- **[W1] MAJOR — criterion 3, rejoin recovery.** Hold the response to A’s first ordinary edit POST **after** the relay accepts it. Hide and show A without closing its tab; allow all subsequent requests to succeed. After A receives the fresh same-lineage hello, type on B. A’s full-state send is queued behind the old POST. `room.ts:62–63,90–105` awaits that send inside the serial event consumer, so A also stops applying B’s *new* edits. A’s later typing remains local until the old ACK settles. On the parent, the fresh full-state batch could post independently. This is a collaboration stall, not evidence of permanent text loss.

## Questions for Authors

- **[Q1]** Does the *same open writer* recover before the obsolete ACK is released? `tests/adapters/collaboration-sse.test.ts:89–134` closes the blocked writer’s scope and verifies delivery to a new reader. It does not establish that property.

## Verdict

Hold the “rejoin recovery is unchanged” claim. Confidence is high in the control-flow finding; the combined delayed-ACK/rejoin order was not run in this read-only review.

## Revision Plan

Retire the old ordinary edit request on stream disconnect, after preserving the bounded hide replay. Let the existing full-state rejoin recover the edits rather than clearing `posting` while the old request is still live. Add the [W1] sequence as the regression check: both writers should see post-reconnect typing **before** the old response is released, with at most one ordinary edit POST active.

## Inline Annotations

> `if (posting && !keepalive) return;`

**[W1]** `sse.ts:100`: `posting` lasts until the old request settles. `disconnect()` closes the EventSource, but only scope disposal aborts the fetch. Reopening that same channel does not release the send slot.

> “Normal error/rejoin, foreign-history rejection and the existing shared UTF-8 65,536-byte closing cap are unchanged.”

**[W1, Q1]** The closing-cap evidence supports the cap. The rejoin evidence does not cover an outstanding ordinary ACK surviving the stream it was sent on.

## Sources

[Sender](file://[MASKED-PATH]