import { Effect, Exit, Queue, Scope, Stream } from "effect";
import { expect, test } from "vitest";
import { Awareness, encodeAwarenessUpdate } from "y-protocols/awareness";
import * as Y from "yjs";
import type { CollaborationTransport } from "../../src/application/ports/collaboration-transport";
import { ClientId, Lineage, LineageMismatch, type Held, type Incoming } from "../../src/domain/collaboration";
import { DocumentId } from "../../src/domain/model";

type Transport = typeof CollaborationTransport.Service;

interface CollaborationHarness {
  readonly transport: Transport;
  forget(id: DocumentId): void | Promise<void>;
  // Hold incoming deliveries from completed sends so a case can release them in a chosen order.
  hold(): void | Promise<void>;
  release(order: (pending: (() => void)[]) => (() => void)[]): void | Promise<void>;
}

export const roomId = DocumentId.make("a4e68391-52f8-4fcd-96dc-876c3d1b6b45");
const lineage = Lineage.make("shared");

export const makeTestDoc = Effect.acquireRelease(Effect.sync(() => new Y.Doc()), doc => Effect.sync(() => doc.destroy()));

export function collaborationTest<E>(name: string, scenario: Effect.Effect<void, E, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(scenario)));
}

export function openTestWriter(transport: Transport, doc: Y.Doc) {
  return Effect.gen(function* () {
    const scope = yield* Scope.fork(yield* Scope.Scope);
    const channel = yield* transport.connect(roomId, ClientId.make(doc.clientID)).pipe(Scope.provide(scope));
    const inbox = yield* Queue.unbounded<Incoming>();
    yield* Stream.runForEach(channel.events, event => Queue.offer(inbox, event)).pipe(Effect.forkScoped, Scope.provide(scope));
    const receive = <Tag extends Incoming["_tag"]>(tag: Tag) => Queue.take(inbox).pipe(
      Effect.timeout("2 seconds"),
      Effect.map(event => {
        expect(event._tag, "next collaboration event").toBe(tag);
        return event as Extract<Incoming, { _tag: Tag }>;
      }),
    );
    return { channel, receive, close: Scope.close(scope, Exit.void) };
  });
}

const expectHeldText = (held: Held, text: string) => Effect.gen(function* () {
  expect(held?.lineage).toBe(lineage);
  const doc = yield* makeTestDoc;
  Y.applyUpdate(doc, held!.state);
  expect(doc.getText("text").toString()).toBe(text);
});

export function collaborationTransportContract(name: string, make: () => CollaborationHarness) {
  collaborationTest(`${name}: joins an empty room and an update must start it first`, Effect.gen(function* () {
    const { transport } = make();
    const doc = yield* makeTestDoc;
    const writer = yield* openTestWriter(transport, doc);
    expect(yield* writer.receive("joined")).toEqual({ _tag: "joined", held: null, presence: [] });
    const failure = yield* Effect.flip(writer.channel.send({ _tag: "update", lineage, update: Y.encodeStateAsUpdate(doc) }));
    expect(failure).toBeInstanceOf(LineageMismatch);
    expect(failure).toMatchObject({ held: null });
  }));

  collaborationTest(`${name}: a first start informs a waiting writer and a second start of that history merges`, Effect.gen(function* () {
    const { transport } = make();
    const aDoc = yield* makeTestDoc;
    const bDoc = yield* makeTestDoc;
    const a = yield* openTestWriter(transport, aDoc);
    const b = yield* openTestWriter(transport, bDoc);
    yield* a.receive("joined");
    expect((yield* b.receive("joined")).held).toBeNull();
    const presence = encodeAwarenessUpdate(new Awareness(aDoc), [aDoc.clientID]);
    yield* a.channel.send({ _tag: "presence", update: presence });
    expect((yield* b.receive("presence")).update).toEqual(presence);
    aDoc.getText("text").insert(0, "seed");
    yield* a.channel.send({ _tag: "start", lineage, state: Y.encodeStateAsUpdate(aDoc) });
    const { held, presence: joinedPresence } = yield* b.receive("joined");
    expect(joinedPresence).toEqual([presence]);
    yield* expectHeldText(held, "seed");
    Y.applyUpdate(bDoc, held!.state);
    const before = Y.encodeStateVector(aDoc);
    aDoc.getText("text").insert(4, " end");
    yield* a.channel.send({ _tag: "update", lineage, update: Y.encodeStateAsUpdate(aDoc, before) });
    bDoc.getText("text").insert(0, "start ");
    const state = Y.encodeStateAsUpdate(bDoc);
    yield* b.channel.send({ _tag: "start", lineage, state });
    expect((yield* a.receive("update")).update).toEqual(state);
    const late = yield* openTestWriter(transport, yield* makeTestDoc);
    yield* expectHeldText((yield* late.receive("joined")).held, "start seed end");
  }));

  collaborationTest(`${name}: another history cannot start or update this room`, Effect.gen(function* () {
    const { transport } = make();
    const shared = yield* makeTestDoc;
    shared.getText("text").insert(0, "shared text");
    const a = yield* openTestWriter(transport, shared);
    yield* a.receive("joined");
    yield* a.channel.send({ _tag: "start", lineage, state: Y.encodeStateAsUpdate(shared) });
    const independent = yield* makeTestDoc;
    independent.getText("text").insert(0, "foreign text");
    const b = yield* openTestWriter(transport, independent);
    yield* b.receive("joined");
    const foreign = Lineage.make("independent");
    const bytes = Y.encodeStateAsUpdate(independent);
    for (const message of [
      { _tag: "start", lineage: foreign, state: bytes },
      { _tag: "update", lineage: foreign, update: bytes },
    ] as const) {
      const failure = yield* Effect.flip(b.channel.send(message));
      expect(failure).toBeInstanceOf(LineageMismatch);
      if (failure._tag === "LineageMismatch") yield* expectHeldText(failure.held, "shared text");
    }
    const lateDoc = yield* makeTestDoc;
    const late = yield* openTestWriter(transport, lateDoc);
    const { held } = yield* late.receive("joined");
    yield* expectHeldText(held, "shared text");
    Y.applyUpdate(lateDoc, held!.state);
    const before = Y.encodeStateVector(lateDoc);
    lateDoc.getText("text").insert(0, "still ");
    const update = Y.encodeStateAsUpdate(lateDoc, before);
    yield* late.channel.send({ _tag: "update", lineage, update });
    expect((yield* a.receive("update")).update).toEqual(update);
  }));

  collaborationTest(`${name}: fans out updates and presence and announces a writer leaving`, Effect.gen(function* () {
    const { transport } = make();
    const doc = yield* makeTestDoc;
    const a = yield* openTestWriter(transport, doc);
    yield* a.receive("joined");
    yield* a.channel.send({ _tag: "start", lineage, state: Y.encodeStateAsUpdate(doc) });
    const b = yield* openTestWriter(transport, yield* makeTestDoc);
    const c = yield* openTestWriter(transport, yield* makeTestDoc);
    yield* b.receive("joined");
    yield* c.receive("joined");
    doc.getText("text").insert(0, "live edit");
    const update = Y.encodeStateAsUpdate(doc);
    yield* a.channel.send({ _tag: "update", lineage, update });
    const awareness = new Awareness(doc);
    awareness.setLocalState({ user: { name: "First writer" } });
    const presence = encodeAwarenessUpdate(awareness, [doc.clientID]);
    yield* a.channel.send({ _tag: "presence", update: presence });
    const lateDoc = yield* makeTestDoc;
    const late = yield* openTestWriter(transport, lateDoc);
    expect((yield* late.receive("joined")).presence).toEqual([presence]);
    yield* a.close;
    for (const other of [b, c]) {
      expect((yield* other.receive("update")).update).toEqual(update);
      expect((yield* other.receive("presence")).update).toEqual(presence);
      expect((yield* other.receive("left")).clientId).toBe(doc.clientID);
    }
    expect((yield* late.receive("left")).clientId).toBe(doc.clientID);
    yield* late.close;
    const rejoined = yield* openTestWriter(transport, lateDoc);
    const joined = yield* rejoined.receive("joined");
    expect(joined.presence).toEqual([]);
    yield* expectHeldText(joined.held, "live edit");
  }));

  collaborationTest(`${name}: forgetting a room makes its writers rejoin and start again`, Effect.gen(function* () {
    const harness = make();
    const doc = yield* makeTestDoc;
    const a = yield* openTestWriter(harness.transport, doc);
    yield* a.receive("joined");
    doc.getText("text").insert(0, "kept");
    const state = Y.encodeStateAsUpdate(doc);
    yield* a.channel.send({ _tag: "start", lineage, state });
    const b = yield* openTestWriter(harness.transport, yield* makeTestDoc);
    yield* expectHeldText((yield* b.receive("joined")).held, "kept");
    yield* Effect.promise(async () => harness.forget(roomId));
    for (const writer of [a, b]) {
      yield* writer.receive("reconnecting");
      expect(yield* writer.receive("joined")).toEqual({ _tag: "joined", held: null, presence: [] });
    }
    yield* a.channel.send({ _tag: "start", lineage, state });
    yield* expectHeldText((yield* b.receive("joined")).held, "kept");
  }));

  collaborationTest(`${name}: holds and releases updates in a different order`, Effect.gen(function* () {
    const harness = make();
    const doc = yield* makeTestDoc;
    const a = yield* openTestWriter(harness.transport, doc);
    yield* a.receive("joined");
    yield* a.channel.send({ _tag: "start", lineage, state: Y.encodeStateAsUpdate(doc) });
    const b = yield* openTestWriter(harness.transport, yield* makeTestDoc);
    yield* b.receive("joined");
    yield* Effect.promise(async () => harness.hold());
    doc.getText("text").insert(0, "a");
    const first = Y.encodeStateAsUpdate(doc);
    const before = Y.encodeStateVector(doc);
    doc.getText("text").insert(1, "b");
    const second = Y.encodeStateAsUpdate(doc, before);
    yield* a.channel.send({ _tag: "update", lineage, update: first });
    yield* a.channel.send({ _tag: "update", lineage, update: second });
    yield* Effect.promise(async () => harness.release(pending => [...pending].reverse()));
    expect((yield* b.receive("update")).update).toEqual(second);
    expect((yield* b.receive("update")).update).toEqual(first);
  }));
}
