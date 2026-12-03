import { Effect, Queue, Schema, Stream } from "effect";
import type { CollaborationTransport } from "../../../application/ports/collaboration-transport";
import { ClientId, Lineage, LineageMismatch, TransportUnavailable, type Incoming, type Outgoing } from "../../../domain/collaboration";

const bytes = Schema.Uint8ArrayFromBase64, base64 = Schema.encodeSync(bytes);
const presence = Schema.Array(bytes);
const decodeHello = Schema.decodeUnknownSync(Schema.Union([
  Schema.Struct({ lineage: Schema.Null, update: Schema.Null, presence }),
  Schema.Struct({ lineage: Lineage, update: bytes, presence }),
]));
function joined(data: unknown): Extract<Incoming, { _tag: "joined" }> {
  const hello = decodeHello(data);
  return { _tag: "joined", held: hello.lineage === null ? null : { lineage: hello.lineage, state: hello.update }, presence: hello.presence };
}
const delta = Schema.decodeUnknownSync(Schema.Struct({ update: bytes }));
const left = Schema.decodeUnknownSync(Schema.Struct({ clientId: ClientId }));
const ok = Schema.decodeUnknownSync(Schema.Struct({ ok: Schema.Literal(true) }));
const mismatch = Schema.decodeUnknownSync(Schema.Struct({ error: Schema.Literals(["NotStarted", "LineageMismatch"]) }));
const unavailable = () => new TransportUnavailable();
// Fetch's 64 KiB keepalive body budget is shared across in-flight requests, not per channel.
let keepingAlive = 0;

export function makeSseTransport(mergeUpdates: (updates: Uint8Array[]) => Uint8Array): typeof CollaborationTransport.Service {
  return {
    connect: (id, clientId) => Effect.gen(function* () {
      const queue = yield* Queue.unbounded<Incoming>();
      const url = `/api/collaboration/${encodeURIComponent(id)}?client=${clientId}`;
      let abort = new AbortController();
      let source: EventSource | undefined, retry: ReturnType<typeof setTimeout> | undefined;
      let closed = false, connected = false, backoff = 250;
      const emit = (event: Incoming) => Queue.offerUnsafe(queue, event);
      function disconnect() {
        source?.close(); source = undefined;
        abort.abort(); // An obsolete POST must not hold the next stream's full-state send behind its ACK.
        clearTimeout(retry); retry = undefined;
        if (!closed && connected) emit({ _tag: "reconnecting" });
        connected = false;
      }
      function reconnect() {
        if (closed || retry !== undefined) return;
        disconnect();
        if (!document.hidden) {
          retry = setTimeout(() => { retry = undefined; open(); }, backoff);
          backoff = Math.min(backoff * 2, 8_000);
        }
      }
      function open() {
        if (closed || document.hidden || source || retry !== undefined) return;
        if (abort.signal.aborted) abort = new AbortController();
        try {
          const stream = new EventSource(url);
          source = stream;
          const listen = (name: string, decode: (data: unknown) => Incoming) => stream.addEventListener(name, (event: MessageEvent<string>) => {
            if (source !== stream) return;
            try {
              if (name !== "hello" && !connected) return reconnect();
              emit(decode(JSON.parse(event.data)));
            } catch { reconnect(); }
          });
          listen("hello", data => {
            const event = joined(data);
            backoff = 250; connected = true;
            return event;
          });
          listen("presence", data => ({ _tag: "presence", ...delta(data) }));
          listen("update", data => ({ _tag: "update", ...delta(data) }));
          listen("left", data => ({ _tag: "left", ...left(data) }));
          stream.onerror = () => { if (source === stream) reconnect(); };
        } catch { reconnect(); }
      }
      const unconfirmed = new Set<Exclude<Outgoing, { _tag: "presence" }>>();
      async function post(message: Outgoing, keepalive = false) {
        const { signal } = abort;
        const body = JSON.stringify({ type: message._tag === "start" ? "seed" : message._tag,
          ...(message._tag !== "presence" && { lineage: message.lineage }),
          update: base64(message._tag === "start" ? message.state : message.update) });
        const size = keepalive ? new Blob([body]).size : 0;
        if (size + keepingAlive > 65_536) throw unavailable();
        keepingAlive += size;
        if (!keepalive && message._tag !== "presence") unconfirmed.add(message);
        try {
          const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive,
            ...(!keepalive && { signal }) });
          if (response.status === 409) {
            if (mismatch(await response.json()).error === "NotStarted") throw new LineageMismatch({ held: null });
            const snapshot = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store", signal });
            if (!snapshot.ok) throw unavailable();
            const { held } = joined(await snapshot.json());
            if (!held || message._tag === "presence" || held.lineage === message.lineage) throw unavailable();
            throw new LineageMismatch({ held });
          }
          if (!response.ok) throw unavailable();
          ok(await response.json());
        } finally {
          keepingAlive -= size;
          if (!keepalive && message._tag !== "presence") unconfirmed.delete(message);
        }
      }
      const batches = new Map<Lineage, { updates: Uint8Array[]; result: PromiseWithResolvers<void> }>();
      let posting = false, timer: ReturnType<typeof setTimeout> | undefined;
      async function flush(keepalive: boolean) {
        clearTimeout(timer); timer = undefined;
        if (posting && !keepalive) return;
        const first = batches.entries().next();
        if (first.done) return;
        const [lineage, pending] = first.value;
        batches.delete(lineage);
        if (!keepalive) posting = true;
        try {
          await post({ _tag: "update", lineage, update: mergeUpdates(pending.updates) }, keepalive);
          pending.result.resolve();
        } catch (error) { pending.result.reject(error); }
        finally { if (!keepalive) { posting = false; void flush(false); } }
      }
      const hide = () => {
        while (batches.size) void flush(true);
        // Tabs can close after the 30 ms flush but before its ACK. Replaying Yjs updates is idempotent.
        for (const message of unconfirmed) void post(message, true).catch(() => { /* Resend local state on the next join. */ });
        unconfirmed.clear(); disconnect();
      };
      const visibility = () => document.hidden ? hide() : open();
      yield* Effect.acquireRelease(Effect.sync(() => {
        document.addEventListener("visibilitychange", visibility);
        window.addEventListener("pagehide", hide);
        window.addEventListener("pageshow", open);
        open();
      }), () => Effect.sync(() => {
        closed = true;
        document.removeEventListener("visibilitychange", visibility);
        window.removeEventListener("pagehide", hide);
        window.removeEventListener("pageshow", open);
        hide(); Queue.shutdownUnsafe(queue);
      }));
      return {
        events: Stream.fromQueue(queue),
        send: message => Effect.tryPromise({
          try: async () => {
            if (closed) throw unavailable();
            if (message._tag !== "update") return post(message);
            let batch = batches.get(message.lineage);
            if (!batch) {
              batch = { updates: [], result: Promise.withResolvers<void>() };
              batches.set(message.lineage, batch);
              if (!posting && timer === undefined) timer = setTimeout(() => void flush(false), 30);
            }
            batch.updates.push(message.update);
            return batch.result.promise;
          },
          catch: error => error instanceof LineageMismatch ? error : unavailable(),
        }),
      };
    }),
  };
}
