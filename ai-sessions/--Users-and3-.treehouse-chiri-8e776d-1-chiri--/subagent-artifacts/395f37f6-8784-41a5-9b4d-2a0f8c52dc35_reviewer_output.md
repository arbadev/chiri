## Summary

**Hold ENG-9b at `10ba6b9`.** The shared contract and ordinary network path are well evidenced, but four cases remain at the transport boundary. None requires changing the editor, storage, or port.

## Strengths

- The exact-head gate records **931 unit and 311 browser tests passing**. The diff leaves the shared contract and existing tests unchanged. The report records zero scan hits.
- The standalone log records two native streams, exact update delivery, and shutdown in **166 ms**. The eight-tab test checks native visibility and foreground sync; it does not claim to test the future editor integration.

## Weaknesses and inline annotations

| | Exact passage | Finding |
|---|---|---|
| **W1 · Blocker: final send** | `batch = undefined;` — `src/adapters/outbound/collaboration/sse.ts:88–98` | Once the 30 ms timer fires, the update leaves the batch **before** its ordinary POST is acknowledged. If the writer closes the page during that interval, the hide handler has nothing to send with keepalive; scope cleanup explicitly aborts the ordinary fetch at line 110. The hide test waits for the previous POST to finish before hiding (`tests/adapters/collaboration-sse.test.ts:67–75`), so it misses the vulnerable interval. This is a missing delivery attempt, not a demand for durable storage. |
| **W2 · Blocker: mismatch ordering** | `throw new LineageMismatch({ held: joined(await snapshot.json()).held });` — `src/adapters/outbound/collaboration/sse.ts:76–80` | The 409 decision and its purported `held` value come from **different requests**. An update can be refused because the room is empty; another writer can then seed that *same history* before the GET. The caller receives a “started separately” failure carrying its **own** lineage. The relevant server decision is `src/adapters/inbound/http/collaboration.ts:115–116`. Distinguish empty from foreign at the refusal point without putting manuscript bytes in the error. |
| **W3 · Blocker: presence validation and ordering** | `client.presence = base64(message.update);` — `src/adapters/inbound/http/collaboration.ts:107–113` | The relay checks length and base64, not whether the bytes are a decodable awareness record for this writer. It retains them for subsequent joins. Even two valid concurrent presence POSTs can complete in reverse order: the older clock then replaces the newer one, and a late joiner sees only the stale cursor. Live peers have awareness clocks; a new peer has no newer clock to compare against. The contract test sends only one presence record. |
| **W4 · Blocker: slow-reader shutdown** | `close() { if (!closed) { cancel(); controller.close(); } },` — `src/adapters/inbound/http/collaboration.ts:72–89` | This removes the writer from accounting immediately but **gracefully drains** already-queued bytes. A backpressured HTTP response can therefore remain active after the writer slot is freed and after `stop()` returns. The pinned Next writer waits for socket drain, and production shutdown waits for active requests (`node_modules/next/dist/server/pipe-readable.js:82–94`; `node_modules/next/dist/server/lib/start-server.js:317–327`). The runtime probe consumes both streams before timing shutdown (`tests/adapters/collaboration-runtime.ts:25–39`). Its timing does not establish the one-second requirement for a stalled reader. |

## Questions for authors

- Is the **browser receive queue** intentionally unbounded (`src/adapters/outbound/collaboration/sse.ts:27–32`)? The server’s stream limit does not bound decoded events retained by a slow local consumer. This is a residual risk, not a fifth blocker.

## Verdict and revision plan

High confidence in W1–W3 from control flow; W4’s precise shutdown time is unmeasured. Retain unacknowledged edits for the budgeted final attempt; make mismatch reporting consistent with the refusal; validate and retain the newest sender-owned presence; distinguish forced disconnection from graceful drain. Add one focused regression per case. Keep the existing green gate and Docker proof.

## Sources

[Reviewed worktree](file://[MASKED-PATH]