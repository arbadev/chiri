import { Effect } from "effect";
import { expect } from "vitest";
import * as Y from "yjs";
import { makeInMemoryHub } from "../../src/adapters/outbound/collaboration/in-memory";
import { Lineage, LineageMismatch, TransportUnavailable, type Held } from "../../src/domain/collaboration";
import { collaborationTest, collaborationTransportContract, makeTestDoc, openTestWriter, roomId } from "../contract/collaboration-transport";

const makeHub = () => makeInMemoryHub((state, update) => Y.mergeUpdates([state, update]));
collaborationTransportContract("In-memory", makeHub);

const lineage = Lineage.make("shared");
const text = (doc: Y.Doc) => doc.getText("text");
const start = (doc: Y.Doc) => ({ _tag: "start", lineage, state: Y.encodeStateAsUpdate(doc) }) as const;
const applyHeld = (doc: Y.Doc, held: Held) => {
  expect(held?.lineage).toBe(lineage);
  Y.applyUpdate(doc, held!.state);
};

collaborationTest("a closed channel cannot send even after the same client reconnects", Effect.gen(function* () {
  const hub = makeHub();
  const doc = yield* makeTestDoc;
  const writer = yield* openTestWriter(hub.transport, doc);
  yield* writer.receive("joined");
  const staleSend = writer.channel.send(start(doc));
  yield* writer.close;
  const rejoined = yield* openTestWriter(hub.transport, doc);
  yield* rejoined.receive("joined");
  expect(yield* Effect.flip(staleSend)).toBeInstanceOf(TransportUnavailable);
}));

collaborationTest("Yjs writers converge after a late join and reversed, repeated delivery", Effect.gen(function* () {
  const hub = makeHub();
  const aDoc = yield* makeTestDoc;
  text(aDoc).insert(0, "[]");
  const a = yield* openTestWriter(hub.transport, aDoc);
  yield* a.receive("joined");
  yield* a.channel.send(start(aDoc));
  const bDoc = yield* makeTestDoc;
  const b = yield* openTestWriter(hub.transport, bDoc);
  applyHeld(bDoc, (yield* b.receive("joined")).held);
  expect(text(bDoc).toString()).toBe("[]");

  hub.hold();
  const base = Y.encodeStateVector(aDoc);
  text(aDoc).insert(1, "A");
  const first = Y.encodeStateAsUpdate(aDoc, base);
  const between = Y.encodeStateVector(aDoc);
  text(aDoc).insert(2, "X");
  const second = Y.encodeStateAsUpdate(aDoc, between);
  text(bDoc).insert(1, "B");
  const concurrent = Y.encodeStateAsUpdate(bDoc, base);
  yield* a.channel.send({ _tag: "update", lineage, update: first });
  yield* a.channel.send({ _tag: "update", lineage, update: second });
  yield* b.channel.send({ _tag: "update", lineage, update: concurrent });
  hub.release(pending => [...pending].reverse().flatMap(deliver => [deliver, deliver]));

  for (const expected of [second, second, first, first]) {
    const { update } = yield* b.receive("update");
    expect(update).toEqual(expected);
    Y.applyUpdate(bDoc, update);
  }
  for (let copy = 0; copy < 2; copy++) {
    const { update } = yield* a.receive("update");
    expect(update).toEqual(concurrent);
    Y.applyUpdate(aDoc, update);
  }
  const merged = text(aDoc).toString();
  expect(text(bDoc).toString()).toBe(merged);
  expect([...merged].sort().join("")).toBe("ABX[]");
}));

collaborationTest("Yjs documents started separately from the same text never merge", Effect.gen(function* () {
  const hub = makeHub();
  const aDoc = yield* makeTestDoc;
  const bDoc = yield* makeTestDoc;
  for (const doc of [aDoc, bDoc]) text(doc).insert(0, "Same heading");
  const a = yield* openTestWriter(hub.transport, aDoc);
  yield* a.receive("joined");
  yield* a.channel.send(start(aDoc));
  const b = yield* openTestWriter(hub.transport, bDoc);
  expect((yield* b.receive("joined")).held?.lineage).toBe(lineage);
  const failure = yield* Effect.flip(b.channel.send({ ...start(bDoc), lineage: Lineage.make("separate") }));
  expect(failure).toBeInstanceOf(LineageMismatch);
  const lateDoc = yield* makeTestDoc;
  const late = yield* openTestWriter(hub.transport, lateDoc);
  applyHeld(lateDoc, (yield* late.receive("joined")).held);
  expect(text(lateDoc).toString()).toBe("Same heading");
}));

collaborationTest("Yjs edits kept by a writer merge after the relay forgets the room", Effect.gen(function* () {
  const hub = makeHub();
  const aDoc = yield* makeTestDoc;
  text(aDoc).insert(0, "ab");
  const a = yield* openTestWriter(hub.transport, aDoc);
  yield* a.receive("joined");
  yield* a.channel.send(start(aDoc));
  const bDoc = yield* makeTestDoc;
  const b = yield* openTestWriter(hub.transport, bDoc);
  applyHeld(bDoc, (yield* b.receive("joined")).held);

  hub.forget(roomId);
  text(aDoc).insert(1, "-Kept-");
  for (const writer of [a, b]) {
    yield* writer.receive("reconnecting");
    expect((yield* writer.receive("joined")).held).toBeNull();
  }
  yield* b.channel.send(start(bDoc));
  applyHeld(aDoc, (yield* a.receive("joined")).held);
  yield* a.channel.send({ _tag: "update", lineage, update: Y.encodeStateAsUpdate(aDoc) });
  Y.applyUpdate(bDoc, (yield* b.receive("update")).update);
  expect(text(aDoc).toString()).toBe("a-Kept-b");
  expect(text(bDoc).toString()).toBe("a-Kept-b");
}));

collaborationTest("two Yjs writers of the same history can start the room together", Effect.gen(function* () {
  const hub = makeHub();
  const aDoc = yield* makeTestDoc;
  const bDoc = yield* makeTestDoc;
  text(aDoc).insert(0, "seed");
  Y.applyUpdate(bDoc, Y.encodeStateAsUpdate(aDoc));
  text(aDoc).insert(0, "left ");
  text(bDoc).insert(4, " right");
  const a = yield* openTestWriter(hub.transport, aDoc);
  const b = yield* openTestWriter(hub.transport, bDoc);
  expect((yield* a.receive("joined")).held).toBeNull();
  expect((yield* b.receive("joined")).held).toBeNull();
  yield* Effect.all([a.channel.send(start(aDoc)), b.channel.send(start(bDoc))], { concurrency: 2 });
  const lateDoc = yield* makeTestDoc;
  const late = yield* openTestWriter(hub.transport, lateDoc);
  applyHeld(lateDoc, (yield* late.receive("joined")).held);
  expect(text(lateDoc).toString()).toBe("left seed right");
}));
