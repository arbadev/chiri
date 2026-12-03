// Bundled only by the browser test: exercise the actual adapter before the editor is wired to it.
import { Effect, Scope, Stream } from "effect";
import * as Y from "yjs";
import type { CollaborationChannel } from "../src/application/ports/collaboration-transport";
import { makeSseTransport } from "../src/adapters/outbound/collaboration/sse";
import { ClientId, Lineage } from "../src/domain/collaboration";
import { DocumentId } from "../src/domain/model";

const doc = new Y.Doc(), lineage = Lineage.make("eight-tab-test"), scope = Effect.runSync(Scope.make());
let channel: CollaborationChannel, joins = 0, reconnects = 0;
export const state = () => ({ joins, reconnects, text: doc.getText().toString() });
export async function connect(id: string) {
  channel = await Effect.runPromise(makeSseTransport(Y.mergeUpdates).connect(DocumentId.make(id), ClientId.make(doc.clientID)).pipe(Scope.provide(scope)));
  await Effect.runPromise(Stream.runForEach(channel.events, event => Effect.sync(() => {
    if (event._tag === "joined") { joins++; if (event.held) Y.applyUpdate(doc, event.held.state); }
    if (event._tag === "update") Y.applyUpdate(doc, event.update);
    if (event._tag === "reconnecting") reconnects++;
  })).pipe(Effect.forkScoped, Scope.provide(scope)));
}
export async function type(text: string, start = false) {
  const before = Y.encodeStateVector(doc);
  doc.getText().insert(doc.getText().length, text);
  const update = Y.encodeStateAsUpdate(doc, before);
  await Effect.runPromise(channel.send(start ? { _tag: "start", lineage, state: update } : { _tag: "update", lineage, update }));
}
