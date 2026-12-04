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
  // No Web Locks: a hidden page closes its stream, as it did before pages counted each other. `crowd()` below adds them.
  vi.stubGlobal("document", page); vi.stubGlobal("window", page); vi.stubGlobal("EventSource", Source); vi.stubGlobal("navigator", {});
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
// One browser profile's Web Locks and BroadcastChannel. `others` are streams other pages hold; `tell` is another page's
// message that it opened one past the cap; `heard` collects the messages this page's streams send.
function crowd() {
  const held = new Set<string>(), channels = new Set<Channel>(), heard: unknown[] = [], state = { queries: 0 };
  class Channel extends EventTarget {
    constructor(readonly name: string) { super(); channels.add(this); }
    postMessage(data: unknown) { for (const other of channels) if (other !== this) queueMicrotask(() => other.dispatchEvent(new MessageEvent("message", { data }))); }
    close() { channels.delete(this); }
  }
  const locks = {
    request: (name: string, callback: () => Promise<void>) => { held.add(name); return Promise.resolve().then(callback).finally(() => held.delete(name)); },
    query: async () => { state.queries++; return { held: [...held].map(name => ({ name, mode: "exclusive" })), pending: [] }; },
  };
  vi.stubGlobal("navigator", { locks }); vi.stubGlobal("BroadcastChannel", Channel);
  const listener = new Channel("chiri:streams");
  listener.addEventListener("message", event => heard.push((event as MessageEvent).data));
  return {
    locks, heard, channels: () => channels.size, held: () => [...held].filter(name => name.startsWith("chiri:stream:") && !name.includes("other")).length,
    others: (count: number) => {
      for (const name of [...held]) if (name.includes("other")) held.delete(name); // Only the other pages' streams; this page's own stay.
      for (let i = 0; i < count; i++) held.add(`chiri:stream:other-${i}`);
    },
    tell: () => listener.postMessage(0),
    // The count query behind a hide has answered, and what it decided has run.
    decided: async (before: number) => { await vi.waitFor(() => expect(state.queries).toBeGreaterThan(before)); await new Promise(resolve => setTimeout(resolve, 0)); },
    queries: () => state.queries,
  };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
collaborationTransportContract("HTTP relay + SSE", harness);
const lineage = Lineage.make("shared");

// DSN-8: a hidden page keeps its stream while its browser holds at most four for the origin, and yields by message.
collaborationTest("a hidden page keeps its stream with four in the browser; its edits and the other writer's still flow, and shown again nothing reconnects or joins twice", Effect.gen(function* () {
  const h = harness(), profile = crowd(), aDoc = yield* makeTestDoc, bDoc = yield* makeTestDoc;
  const a = yield* openTestWriter(h.transport, aDoc), b = yield* openTestWriter(h.transport, bDoc);
  yield* a.receive("joined"); yield* b.receive("joined");
  yield* a.channel.send({ _tag: "start", lineage, state: Y.encodeStateAsUpdate(aDoc) });
  yield* Effect.promise(() => vi.waitFor(() => expect(profile.held()).toBe(2)));
  profile.others(2); // Two writers here, two pages elsewhere: four.
  const before = profile.queries();
  h.hidden(true);
  yield* Effect.promise(() => profile.decided(before));
  expect(h.streams.map(stream => stream.abort.signal.aborted)).toEqual([false, false]);
  const edit = (text: string) => {
    const was = Y.encodeStateVector(bDoc);
    bDoc.getText().insert(0, text);
    return Effect.runPromise(b.channel.send({ _tag: "update", lineage, update: Y.encodeStateAsUpdate(bDoc, was) }));
  };
  yield* Effect.promise(() => edit("while hidden"));
  expect((yield* a.receive("update"))._tag).toBe("update");
  h.hidden(false);
  yield* Effect.promise(() => edit("shown"));
  expect((yield* a.receive("update"))._tag).toBe("update"); // Next in line: no reconnecting, no second joined.
  expect(h.streams).toHaveLength(2);
}));

collaborationTest("a hidden page gives its stream up when its browser holds more than four, and rejoins when shown", Effect.gen(function* () {
  const h = harness(), profile = crowd(), doc = yield* makeTestDoc, writer = yield* openTestWriter(h.transport, doc);
  yield* writer.receive("joined");
  yield* Effect.promise(() => vi.waitFor(() => expect(profile.held()).toBe(1)));
  profile.others(4); // Four elsewhere and this one: five.
  const before = profile.queries();
  h.hidden(true);
  yield* Effect.promise(() => profile.decided(before));
  expect(h.streams[0]?.abort.signal.aborted).toBe(true);
  yield* writer.receive("reconnecting");
  h.hidden(false);
  expect((yield* writer.receive("joined")).held).toBeNull();
  expect(h.streams).toHaveLength(2);
}));

collaborationTest("a hidden page yields at once when a later page opens a stream past the cap; a visible page does not", Effect.gen(function* () {
  const h = harness(), profile = crowd(), doc = yield* makeTestDoc, writer = yield* openTestWriter(h.transport, doc);
  yield* writer.receive("joined");
  yield* Effect.promise(() => vi.waitFor(() => expect(profile.held()).toBe(1)));
  profile.others(2);
  profile.tell(); // Visible: nothing to give up.
  yield* Effect.promise(() => new Promise(resolve => setTimeout(resolve, 5)));
  expect(h.streams[0]?.abort.signal.aborted).toBe(false);
  const before = profile.queries();
  h.hidden(true);
  yield* Effect.promise(() => profile.decided(before));
  expect(h.streams[0]?.abort.signal.aborted).toBe(false); // Three in all: kept.
  profile.others(4); profile.tell(); // Another page opened a stream: five in all. No timer runs here.
  yield* Effect.promise(() => vi.waitFor(() => expect(h.streams[0]?.abort.signal.aborted).toBe(true)));
  yield* writer.receive("reconnecting");
}));

collaborationTest("the page that opens a stream past the cap says so; one that stays within it does not", Effect.gen(function* () {
  const h = harness(), profile = crowd();
  profile.others(3);
  const doc = yield* makeTestDoc, within = yield* openTestWriter(h.transport, doc);
  yield* within.receive("joined");
  yield* Effect.promise(() => vi.waitFor(() => expect(profile.held()).toBe(1)));
  yield* Effect.promise(() => new Promise(resolve => setTimeout(resolve, 5)));
  expect(profile.heard).toEqual([]);
  yield* within.close;
  profile.others(4);
  const past = yield* openTestWriter(h.transport, yield* makeTestDoc);
  yield* past.receive("joined");
  yield* Effect.promise(() => vi.waitFor(() => expect(profile.heard).toEqual([0])));
}));

collaborationTest("leaving the page closes a counted stream and releases its lock", Effect.gen(function* () {
  const h = harness(), profile = crowd(), doc = yield* makeTestDoc, writer = yield* openTestWriter(h.transport, doc);
  yield* writer.receive("joined");
  yield* Effect.promise(() => vi.waitFor(() => expect(profile.held()).toBe(1)));
  expect(profile.channels()).toBe(2); // This stream's, and the listener the case itself keeps.
  window.dispatchEvent(new Event("pagehide"));
  expect(h.streams[0]?.abort.signal.aborted).toBe(true);
  yield* Effect.promise(() => vi.waitFor(() => expect(profile.held()).toBe(0)));
  expect(profile.channels()).toBe(1); // The channel went with its stream.
}));

collaborationTest("a page hidden and shown again before the count answers keeps its stream, even with more than four held", Effect.gen(function* () {
  const h = harness(), profile = crowd(), doc = yield* makeTestDoc, writer = yield* openTestWriter(h.transport, doc);
  yield* writer.receive("joined");
  yield* Effect.promise(() => vi.waitFor(() => expect(profile.held()).toBe(1)));
  profile.others(4); // Five in all: a page that stays hidden would give its stream up.
  const before = profile.queries();
  h.hidden(true); h.hidden(false); // Back in front of the writer before the count has answered.
  yield* Effect.promise(() => profile.decided(before));
  expect(h.streams[0]?.abort.signal.aborted).toBe(false); // A visible page never loses its stream to a decision made while it was hidden.
  expect(h.streams).toHaveLength(1);
}));

collaborationTest("hiding with room to keep the stream still flushes the last batch with keepalive first", Effect.gen(function* () {
  const h = harness(), profile = crowd(), doc = yield* makeTestDoc, writer = yield* openTestWriter(h.transport, doc);
  yield* writer.receive("joined");
  yield* writer.channel.send({ _tag: "start", lineage, state: Y.encodeStateAsUpdate(doc) });
  yield* Effect.promise(() => vi.waitFor(() => expect(profile.held()).toBe(1)));
  const before = profile.queries(), posts = h.posts.length;
  const was = Y.encodeStateVector(doc);
  doc.getText().insert(0, "last words");
  const sent = Effect.runPromise(writer.channel.send({ _tag: "update", lineage, update: Y.encodeStateAsUpdate(doc, was) }));
  h.hidden(true); // Before the 30 ms batch has gone.
  yield* Effect.promise(() => sent);
  expect(h.posts.slice(posts).map(post => post.keepalive)).toEqual([true]);
  yield* Effect.promise(() => profile.decided(before));
  expect(h.streams[0]?.abort.signal.aborted).toBe(false); // And the stream stays: one held, nowhere near the limit.
}));

// Without a usable count a hidden page never holds a stream on a guess: it closes it, as it did before.
for (const [broken, setup] of [
  ["a refused lock", (world: ReturnType<typeof crowd>) => { world.locks.request = () => Promise.reject(new DOMException("denied", "SecurityError")); }],
  ["no BroadcastChannel", () => { vi.stubGlobal("BroadcastChannel", undefined); }],
  ["a count that fails", (world: ReturnType<typeof crowd>) => { world.locks.query = () => Promise.reject(new Error("gone")); }],
] as const) collaborationTest(`hiding closes the stream as before with ${broken}`, Effect.gen(function* () {
  const h = harness(), world = crowd(), doc = yield* makeTestDoc;
  setup(world);
  const writer = yield* openTestWriter(h.transport, doc);
  yield* writer.receive("joined");
  yield* Effect.promise(() => new Promise(resolve => setTimeout(resolve, 5))); // A granted lock would be counted by now.
  h.hidden(true);
  yield* Effect.promise(() => vi.waitFor(() => expect(h.streams[0]?.abort.signal.aborted).toBe(true)));
}));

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
