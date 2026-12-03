import { Effect, Queue, Stream } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import * as Y from "yjs";
import { makeCollaborationRelay } from "../../src/adapters/inbound/http/collaboration";
import { makeSseTransport } from "../../src/adapters/outbound/collaboration/sse";
import { ClientId, Lineage, type Incoming } from "../../src/domain/collaboration";
import { collaborationTest, collaborationTransportContract, makeTestDoc, openTestWriter, roomId } from "../contract/collaboration-transport";

// Node has no browser EventSource. Deliver the real handler's SSE frames as MessageEvents;
// the browser test exercises the native implementation and HTTP sockets.
function harness() {
  let relay = makeCollaborationRelay(), pending: (() => void)[] | null = null;
  const page = Object.assign(new EventTarget(), { hidden: false });
  const streams: Source[] = [];
  const posts: RequestInit[] = [];
  const address = (url: string) => ({ params: Promise.resolve({ documentId: new URL(url).pathname.split("/").pop()! }) });
  class Source extends EventTarget {
    onerror?: () => void;
    readonly abort = new AbortController();
    constructor(path: string) {
      super(); streams.push(this);
      const url = new URL(path, "http://relay.test").href;
      void relay.get(new Request(url, { signal: this.abort.signal }), address(url)).then(async response => {
        const reader = response.body!.getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          const match = /^event: (\w+)\ndata: (.+)\n\n$/.exec(new TextDecoder().decode(value));
          if (!match) continue;
          const deliver = () => this.dispatchEvent(new MessageEvent(match[1]!, { data: match[2]! }));
          if (pending) pending.push(deliver); else deliver();
        }
      }).catch(error => {
        if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
      }).then(() => { if (!this.abort.signal.aborted) this.onerror?.(); });
    }
    close() { this.abort.abort(); }
  }
  vi.stubGlobal("document", page); vi.stubGlobal("window", page); vi.stubGlobal("EventSource", Source);
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    const url = new URL(path, "http://relay.test").href, request = new Request(url, init);
    if (request.method === "POST") { posts.push(init); return relay.post(request, address(url)); }
    return relay.get(request, address(url));
  });
  return { transport: makeSseTransport(Y.mergeUpdates), posts, streams,
    forget: () => { relay.stop(); relay = makeCollaborationRelay(); },
    hold: () => { pending = []; },
    release: (order: (p: (() => void)[]) => (() => void)[]) => { const deliveries = pending!; pending = null; order(deliveries).forEach(run => run()); },
    hidden: (value: boolean) => { page.hidden = value; page.dispatchEvent(new Event("visibilitychange")); },
  };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
collaborationTransportContract("HTTP relay + SSE", harness);
const lineage = Lineage.make("shared");

collaborationTest("a burst is one POST after 30 ms; the last batch flushes on hide and show rejoins", Effect.gen(function* () {
  const h = harness(), doc = yield* makeTestDoc, writer = yield* openTestWriter(h.transport, doc);
  yield* writer.receive("joined");
  yield* writer.channel.send({ _tag: "start", lineage, state: Y.encodeStateAsUpdate(doc) });
  function edit(text: string) {
    const before = Y.encodeStateVector(doc);
    doc.getText().insert(doc.getText().length, text);
    return Effect.runPromise(writer.channel.send({ _tag: "update", lineage, update: Y.encodeStateAsUpdate(doc, before) }));
  }
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const burst = [edit("one"), edit(" two")];
  yield* Effect.promise(async () => {
    await vi.advanceTimersByTimeAsync(29);
    expect(h.posts).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await Promise.all(burst);
    expect(h.posts).toHaveLength(2);
    const last = edit(" three");
    h.hidden(true);
    await last;
  });
  vi.useRealTimers();
  expect(h.posts[2]?.keepalive).toBe(true);
  expect(h.streams[0]?.abort.signal.aborted).toBe(true);
  yield* writer.receive("reconnecting");
  h.hidden(false);
  const joined = yield* writer.receive("joined"), replica = yield* makeTestDoc;
  Y.applyUpdate(replica, joined.held!.state);
  expect(replica.getText().toString()).toBe("one two three");
  yield* writer.close;
  expect((yield* Effect.flip(writer.channel.send({ _tag: "presence", update: Uint8Array.of(0) })))._tag).toBe("TransportUnavailable");
}));

collaborationTest("hiding after a burst was POSTed but before its ACK repeats the edit once with keepalive", Effect.gen(function* () {
  const h = harness(), doc = yield* makeTestDoc, writer = yield* openTestWriter(h.transport, doc);
  yield* writer.receive("joined");
  yield* writer.channel.send({ _tag: "start", lineage, state: Y.encodeStateAsUpdate(doc) });
  const normal = fetch, inFlight = Promise.withResolvers<void>(), kept = Promise.withResolvers<void>();
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    if (init.keepalive) return normal(url, init).then(response => { kept.resolve(); return response; });
    inFlight.resolve();
    return new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("Tab closed")), { once: true }));
  });
  doc.getText().insert(0, "last words");
  const original = Effect.runPromise(Effect.result(writer.channel.send({ _tag: "update", lineage, update: Y.encodeStateAsUpdate(doc) })));
  yield* Effect.promise(() => inFlight.promise);
  h.hidden(true);
  yield* writer.close;
  yield* Effect.promise(() => kept.promise);
  expect((yield* Effect.promise(() => original))._tag).toBe("Failure");
  expect(h.posts.filter(post => post.keepalive)).toHaveLength(1);
  h.hidden(false);
  const copy = yield* makeTestDoc, late = yield* openTestWriter(h.transport, copy);
  Y.applyUpdate(copy, (yield* late.receive("joined")).held!.state);
  expect(copy.getText().toString()).toBe("last words");
}));

collaborationTest("closing behind a slow edit replays it and also flushes the unsent batch", Effect.gen(function* () {
  const h = harness(), doc = yield* makeTestDoc, writer = yield* openTestWriter(h.transport, doc);
  yield* writer.receive("joined");
  yield* writer.channel.send({ _tag: "start", lineage, state: Y.encodeStateAsUpdate(doc) });
  const normal = fetch, started = Promise.withResolvers<void>();
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    if (init.keepalive) return normal(url, init);
    started.resolve(); return new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("closed"))));
  });
  const edit = (words: string) => {
    const before = Y.encodeStateVector(doc);
    doc.getText().insert(doc.getText().length, words);
    return Effect.runPromise(Effect.result(writer.channel.send({ _tag: "update", lineage, update: Y.encodeStateAsUpdate(doc, before) })));
  };
  const first = edit("First"); yield* Effect.promise(() => started.promise);
  const queued = edit(" and last");
  yield* writer.close;
  const [aborted, flushed] = yield* Effect.promise(() => Promise.all([first, queued]));
  expect([aborted._tag, flushed._tag]).toEqual(["Failure", "Success"]);
  expect(h.posts.filter(p => p.keepalive)).toHaveLength(2);
  const copy = yield* makeTestDoc, late = yield* openTestWriter(h.transport, copy);
  Y.applyUpdate(copy, (yield* late.receive("joined")).held!.state);
  expect(copy.getText().toString()).toBe("First and last");
}));

collaborationTest("an empty-room refusal stays empty even if that history starts before the reply arrives", Effect.gen(function* () {
  const h = harness(), doc = yield* makeTestDoc, writer = yield* openTestWriter(h.transport, doc);
  yield* writer.receive("joined");
  const normal = fetch, state = Y.encodeStateAsUpdate(doc);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const response = await normal(url, init);
    if (response.status === 409) await normal(url, { ...init, body: JSON.stringify({ type: "seed", lineage, update: Buffer.from(state).toString("base64") }) });
    return response;
  });
  const refused = yield* Effect.flip(writer.channel.send({ _tag: "update", lineage, update: state }));
  expect(refused).toMatchObject({ _tag: "LineageMismatch", held: null });
  yield* writer.channel.send({ _tag: "update", lineage, update: state });
}));

collaborationTest("in-flight hide flushes share a 64 KiB UTF-8 budget and a large batch is never sent as keepalive", Effect.gen(function* () {
  const h = harness(), docs = [yield* makeTestDoc, yield* makeTestDoc, yield* makeTestDoc];
  const writers = yield* Effect.forEach(docs, doc => openTestWriter(h.transport, doc));
  for (const writer of writers) yield* writer.receive("joined");
  const results = docs.map((doc, i) => {
    doc.getText().insert(0, "a".repeat(i === 2 ? 65_536 : 32_000));
    return Effect.runPromise(Effect.result(writers[i]!.channel.send({ _tag: "update", lineage, update: Y.encodeStateAsUpdate(doc) })));
  });
  h.hidden(true);
  const settled = yield* Effect.promise(() => Promise.all(results));
  expect(h.posts).toHaveLength(1);
  expect(h.posts[0]?.keepalive).toBe(true);
  expect(new Blob([String(h.posts[0]?.body)]).size).toBeLessThanOrEqual(65_536);
  expect(settled.map(r => r._tag === "Failure" && r.failure._tag)).toEqual(["LineageMismatch", "TransportUnavailable", "TransportUnavailable"]);
}));

collaborationTest("initial failures and pageshow during backoff cannot pre-empt the retry or precede the first joined", Effect.gen(function* () {
  const h = harness(), doc = yield* makeTestDoc;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  h.hold();
  const writer = yield* openTestWriter(h.transport, doc);
  h.streams[0]!.onerror!();
  window.dispatchEvent(new Event("pageshow"));
  yield* Effect.promise(async () => {
    await vi.advanceTimersByTimeAsync(249); expect(h.streams).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.streams).toHaveLength(2);
    h.streams[1]!.onerror!();
    await vi.advanceTimersByTimeAsync(499); expect(h.streams).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1); expect(h.streams).toHaveLength(3);
  });
  h.release(events => events);
  vi.useRealTimers();
  expect((yield* writer.receive("joined")).held).toBeNull();
}));

test("malformed inbound messages are never delivered; terminal EventSource failures back off until a valid hello", async () => {
  const h = harness();
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const channel = yield* h.transport.connect(roomId, ClientId.make(7)), inbox = yield* Queue.unbounded<Incoming>();
    yield* Stream.runForEach(channel.events, e => Queue.offer(inbox, e)).pipe(Effect.forkScoped);
    expect((yield* Queue.take(inbox))._tag).toBe("joined");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    h.streams[0]!.dispatchEvent(new MessageEvent("update", { data: '{"update":"not!base64"}' }));
    expect((yield* Queue.take(inbox))._tag).toBe("reconnecting");
    const terminal = vi.fn(function () { throw new Error("offline"); });
    const working = EventSource;
    vi.stubGlobal("EventSource", terminal);
    yield* Effect.promise(async () => {
      await vi.advanceTimersByTimeAsync(249); expect(terminal).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1); expect(terminal).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(499); expect(terminal).toHaveBeenCalledTimes(1);
      vi.stubGlobal("EventSource", working);
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(h.streams).toHaveLength(2);
    expect((yield* Queue.take(inbox))._tag).toBe("joined");
  })));
});
