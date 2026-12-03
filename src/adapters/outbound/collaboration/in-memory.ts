// The fake transport for tests. One hub stands for the relay; every editor in a test connects to it.
// Delivery can be held back, reordered and repeated to prove the sync does not depend on it.
import { Effect, Queue, Stream } from "effect";
import type { CollaborationTransport } from "../../../application/ports/collaboration-transport";
import { LineageMismatch, TransportUnavailable, type ClientId, type Held, type Incoming } from "../../../domain/collaboration";
import type { DocumentId } from "../../../domain/model";

type Member = { clientId: ClientId; deliver(event: Incoming): void };
type Room = { held: Held; members: Set<Member>; presence: Map<ClientId, Uint8Array> };

/** `merge` joins two updates into one state; tests pass the sync library's own function, so the fake stays library-free. */
export function makeInMemoryHub(merge: (state: Uint8Array, update: Uint8Array) => Uint8Array) {
  const rooms = new Map<DocumentId, Room>();
  let held: (() => void)[] | null = null;
  const later = (run: () => void) => held ? void held.push(run) : run();
  const room = (id: DocumentId) => rooms.get(id) ?? rooms.set(id, { held: null, members: new Set(), presence: new Map() }).get(id)!;
  const transport: typeof CollaborationTransport.Service = {
    connect: (documentId, clientId) => Effect.gen(function*() {
      const queue = yield* Queue.unbounded<Incoming>();
      const r = room(documentId), member: Member = { clientId, deliver: event => later(() => Queue.offerUnsafe(queue, event)) };
      const joined = (): Incoming => ({ _tag: "joined", held: r.held, presence: [...r.presence.values()] });
      yield* Effect.acquireRelease(Effect.sync(() => {
        r.members.add(member);
        member.deliver(joined());
      }), () => Effect.sync(() => {
        r.members.delete(member);
        Queue.shutdownUnsafe(queue);
        r.presence.delete(clientId);
        for (const other of r.members) other.deliver({ _tag: "left", clientId });
      }));
      const others = () => [...r.members].filter(other => other !== member);
      return {
        events: Stream.fromQueue(queue),
        send: message => Effect.suspend<void, LineageMismatch | TransportUnavailable, never>(() => {
          if (!r.members.has(member)) return Effect.fail(new TransportUnavailable());
          if (message._tag === "presence") {
            r.presence.set(clientId, message.update);
            for (const other of others()) other.deliver(message);
            return Effect.void;
          }
          if (!r.held) {
            // Nothing held: only a start is accepted (held null tells the sender to start it).
            if (message._tag !== "start") return Effect.fail(new LineageMismatch({ held: null }));
            r.held = { lineage: message.lineage, state: message.state };
            // Everyone waiting is told what the room now holds.
            const snapshot = joined();
            for (const other of others()) other.deliver(snapshot);
            return Effect.void;
          }
          // Another lineage was started separately and is never merged.
          if (r.held.lineage !== message.lineage) return Effect.fail(new LineageMismatch({ held: r.held }));
          // A second start of the same history (two writers back after a restart) merges like an update.
          const update = message._tag === "start" ? message.state : message.update;
          r.held = { lineage: r.held.lineage, state: merge(r.held.state, update) };
          for (const other of others()) other.deliver({ _tag: "update", update });
          return Effect.void;
        }),
      };
    }),
  };
  return {
    transport,
    /** Stop delivering until `release`; `release(order)` then delivers in another order, optionally twice. */
    hold: () => { held ??= []; },
    release: (order: (pending: (() => void)[]) => (() => void)[] = pending => pending) => {
      const pending = held ?? [];
      held = null;
      for (const run of order(pending)) run();
    },
    /** Forget a document the way a relay restart would, and tell its members to reconnect. */
    forget: (id: DocumentId) => {
      const r = rooms.get(id);
      if (!r) return;
      r.held = null;
      r.presence.clear();
      for (const member of r.members) { member.deliver({ _tag: "reconnecting" }); member.deliver({ _tag: "joined", held: null, presence: [] }); }
    },
  };
}
