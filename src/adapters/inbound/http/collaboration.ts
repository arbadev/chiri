import { Schema } from "effect";
import { createDecoder, hasContent, readVarString, readVarUint } from "lib0/decoding";
import { mergeUpdates } from "yjs";
import { ClientId, Lineage, type Held } from "../../../domain/collaboration";
import { DocumentId } from "../../../domain/model";
import { readBody } from "./body";

const bytes = Schema.Uint8ArrayFromBase64;
const decodeMessage = Schema.decodeUnknownSync(Schema.Union([
  Schema.Struct({ type: Schema.Literals(["seed", "update"]), lineage: Lineage, update: bytes }),
  Schema.Struct({ type: Schema.Literal("presence"), update: bytes }),
]));
const maxRooms = 128, maxClients = 32, maxStateBytes = 2 * 1024 * 1024, maxPresenceBytes = 16 * 1024;
const streamBudget = 4 * 1024 * 1024;
const emptyUpdate = Uint8Array.of(0, 0);
const encoder = new TextEncoder();
const frame = (event: string, data: unknown) => encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
const heartbeat = encoder.encode(": keep-alive\n\n");
const base64 = (update: Uint8Array) => Buffer.from(update).toString("base64");
// Once a stream ends, also end its HTTP/1 socket. Otherwise next start can wait for the client's next retry.
const headers = { "Content-Type": "text/event-stream", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no", Connection: "close" };
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
const badRequest = () => json({ error: "InvalidRequest" }, 400);
const busy = () => json({ error: "TransportUnavailable" }, 503);

type Address = { params: Promise<{ documentId: string }> };
async function address(request: Request, { params }: Address) {
  const client = new URL(request.url).searchParams.get("client");
  if (!client || !/^-?\d+$/.test(client)) throw new Error("Invalid client");
  return { id: Schema.decodeUnknownSync(DocumentId)((await params).documentId.toLowerCase()), clientId: ClientId.make(Number(client)) };
}
const decodePresenceState = Schema.decodeUnknownSync(Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)));
function readPresence(bytes: Uint8Array, clientId: ClientId) {
  const d = createDecoder(bytes);
  if (readVarUint(d) !== 1 || readVarUint(d) !== clientId) throw new Error("Invalid presence");
  const clock = readVarUint(d), state = decodePresenceState(JSON.parse(readVarString(d)));
  if (!Number.isSafeInteger(clock) || hasContent(d)) throw new Error("Invalid presence");
  return { clock, update: state === null ? null : base64(bytes) };
}
type Client = { presence: ReturnType<typeof readPresence> | undefined; write(chunk: Uint8Array): void; close(): void };
type Room = { held: Held; clients: Map<ClientId, Client>; lastUsed: number };
const hello = (room?: Room) => ({
  lineage: room?.held?.lineage ?? null, update: room?.held ? base64(room.held.state) : null,
  presence: room ? [...room.clients.values()].flatMap(c => c.presence?.update ? [c.presence.update] : []) : [],
});
function broadcast(room: Room, except: ClientId, event: string, data: unknown) {
  const chunk = frame(event, data);
  for (const [id, client] of room.clients) if (id !== except) client.write(chunk);
}

export function makeCollaborationRelay() {
  const rooms = new Map<DocumentId, Room>();
  let stopping = false, clock = 0;
  function roomFor(id: DocumentId) {
    const room = rooms.get(id);
    if (room) { room.lastUsed = ++clock; return room; }
    if (rooms.size >= maxRooms) {
      let oldest: [DocumentId, Room] | undefined;
      for (const entry of rooms) if (!entry[1].clients.size && (!oldest || entry[1].lastUsed < oldest[1].lastUsed)) oldest = entry;
      if (!oldest) return;
      rooms.delete(oldest[0]);
    }
    const created: Room = { held: null, clients: new Map(), lastUsed: ++clock };
    rooms.set(id, created);
    return created;
  }
  return {
    stop() {
      stopping = true;
      for (const room of rooms.values()) for (const client of room.clients.values()) client.close();
    },
    async get(request: Request, at: Address) {
      let destination;
      try { destination = await address(request, at); } catch { return badRequest(); }
      const { id, clientId } = destination;
      if (stopping) return new Response(null, { headers });
      // A mismatch has a redacted error body. Its sender reads the held state in a successful response.
      if (request.headers.get("accept") === "application/json") {
        const existing = rooms.get(id);
        if (existing) existing.lastUsed = ++clock;
        return json(hello(existing));
      }
      // Next answers HEAD with this handler and never reads or cancels the body, so a HEAD must not join a room.
      if (request.method === "HEAD") return new Response(null, { headers });
      const room = roomFor(id);
      if (!room || (!room.clients.has(clientId) && room.clients.size >= maxClients)) return busy();
      let cancel: () => void;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const previous = room.clients.get(clientId);
          let closed = false;
          const client: Client = {
            presence: previous?.presence,
            write(chunk) {
              // A stalled reader must rejoin from the snapshot, not grow an unbounded queue.
              if ((controller.desiredSize ?? 0) < chunk.byteLength) client.close();
              else controller.enqueue(chunk);
            },
            close() {
              if (closed) return;
              cancel();
              // Do not keep draining a slow subscriber's queued frames after disconnect or shutdown.
              if (controller.desiredSize === streamBudget) controller.close();
              else controller.error(new DOMException("Stream closed", "AbortError"));
            },
          };
          const beat = setInterval(() => client.write(heartbeat), 15_000);
          cancel = () => {
            if (closed) return;
            closed = true;
            clearInterval(beat);
            request.signal.removeEventListener("abort", client.close);
            // A delayed abort of a replaced stream cannot remove the new writer's presence.
            if (room.clients.get(clientId) !== client) return;
            room.clients.delete(clientId);
            room.lastUsed = ++clock;
            if (!stopping) broadcast(room, clientId, "left", { clientId });
            if (!room.held && !room.clients.size) rooms.delete(id);
          };
          room.clients.set(clientId, client);
          previous?.close();
          client.write(frame("hello", hello(room)));
          request.signal.addEventListener("abort", client.close, { once: true });
          if (request.signal.aborted) client.close();
        },
        cancel: () => cancel(),
      }, new ByteLengthQueuingStrategy({ highWaterMark: streamBudget }));
      return new Response(stream, { headers });
    },
    async post(request: Request, at: Address) {
      try {
        const { id, clientId } = await address(request, at);
        const message = decodeMessage(await readBody(request));
        if (stopping) return busy();
        let room = rooms.get(id);
        if (message.type === "presence") {
          if (message.update.length > maxPresenceBytes) return badRequest();
          const presence = readPresence(message.update, clientId), client = room?.clients.get(clientId);
          const previous = client?.presence;
          // At equal clocks only a removal wins, as in y-protocols/awareness.
          if (room && client && (!previous || presence.clock > previous.clock || (presence.clock === previous.clock && !presence.update && previous.update))) {
            client.presence = presence;
            broadcast(room, clientId, "presence", { update: presence.update ?? base64(message.update) });
          }
        } else {
          const held = room?.held;
          if (!held && message.type !== "seed") return json({ error: "NotStarted" }, 409);
          if (held && held.lineage !== message.lineage) return json({ error: "LineageMismatch" }, 409);
          // Merge before mutating the room, including on the first start: a malformed update cannot seed it.
          const state = mergeUpdates([held?.state ?? emptyUpdate, message.update]);
          // Count JSON escaping so even a full room's base64 state and presence fit in its first hello.
          if (state.length + Buffer.byteLength(JSON.stringify(message.lineage)) > maxStateBytes) return json({ error: "StateTooLarge" }, 413);
          room ??= roomFor(id);
          if (!room) return busy();
          room.lastUsed = ++clock;
          room.held = { lineage: message.lineage, state };
          if (!held) {
            broadcast(room, clientId, "hello", hello(room));
            return json({ ok: true }, 201);
          }
          broadcast(room, clientId, "update", { update: base64(message.update) });
        }
        return json({ ok: true });
      } catch { return badRequest(); }
    },
  };
}

/** Instrumentation, route bundles and dev reloads all use one set of rooms and signal listeners. */
export function serverCollaborationRelay() {
  const server = globalThis as typeof globalThis & { chiriCollaboration?: ReturnType<typeof makeCollaborationRelay> };
  if (!server.chiriCollaboration) {
    const relay = makeCollaborationRelay();
    process.once("SIGTERM", relay.stop);
    process.once("SIGINT", relay.stop);
    server.chiriCollaboration = relay;
  }
  return server.chiriCollaboration;
}
