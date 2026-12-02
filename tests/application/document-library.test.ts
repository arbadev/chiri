import { readFileSync } from "node:fs";
import { Effect, Layer, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { TestClock } from "effect/testing";
import { expect, test } from "vitest";
import { InMemoryDocumentRepository } from "../../src/adapters/outbound/document/in-memory";
import { FakeSuggestionGenerator } from "../../src/adapters/outbound/suggestion/fake";
import { createDocument, listDocuments, openDocument } from "../../src/application/document-library";
import { acceptSuggestion, recordEdit } from "../../src/application/documents";
import type { DocumentRepository } from "../../src/application/ports/document-repository";
import { requestSuggestion } from "../../src/application/request-suggestion";
import { DocumentId } from "../../src/domain/model";
import { otherId } from "../fixtures/eng-2";

const services = Layer.merge(InMemoryDocumentRepository, SecureRandom.layerWebCrypto);
const inMemory = <A, E>(program: Effect.Effect<A, E, DocumentRepository | SecureRandom.SecureRandom>) =>
  Effect.runPromise(program.pipe(Effect.provide(services), Effect.provide(TestClock.layer())));

test("create starts an empty document, or one from given Markdown, each with a new id at revision zero; list shows the newest first", () => inMemory(Effect.gen(function*() {
  const empty = yield* createDocument();
  expect(empty).toMatchObject({ markdown: "", revision: 0 });
  expect(Schema.is(DocumentId)(empty.id)).toBe(true);
  yield* TestClock.adjust("1 second");
  const starter = yield* createDocument("# Starter\n\nSome text.");
  expect(starter).toMatchObject({ markdown: "# Starter\n\nSome text.", revision: 0 });
  expect(starter.id).not.toBe(empty.id);
  expect(yield* listDocuments()).toEqual([{ id: starter.id, title: "Starter", opening: "Some text.", savedAt: 1000 }, { id: empty.id, title: null, opening: "", savedAt: 0 }]);
  expect(yield* openDocument(empty.id)).toEqual(empty);
  expect(yield* openDocument(starter.id)).toEqual(starter);
})));

test("opening a missing document is DocumentNotFound and creates nothing", () => inMemory(Effect.gen(function*() {
  expect((yield* Effect.flip(openDocument(otherId)))._tag).toBe("DocumentNotFound");
  expect(yield* listDocuments()).toEqual([]);
  expect((yield* Effect.flip(openDocument(otherId)))._tag).toBe("DocumentNotFound");
})));

test("a suggestion requested for document A is refused in document B by its identifier, and applies to an unchanged A", () => {
  const starter = readFileSync("src/content/starter.md", "utf8");
  const from = starter.indexOf("We are able"), target = { from, to: starter.indexOf("\n\n", from) };
  expect(from).toBeGreaterThan(0);
  return Effect.runPromise(Effect.gen(function*() {
    // Same starter, so the same text at the same revision: only the identifier tells the documents apart.
    const a = yield* createDocument(starter), b = yield* createDocument(starter);
    const forA = yield* requestSuggestion({ documentId: a.id, baseRevision: a.revision, markdown: a.markdown, target, instruction: "Improve", history: [] })
      .pipe(Effect.flatMap(({ outcome }) => Effect.fromResult(outcome)));
    expect(forA.documentId).toBe(a.id);
    expect((yield* Effect.flip(acceptSuggestion(b, forA)))._tag).toBe("DocumentMismatch");
    // B's own edits move its revision; the identifier still refuses.
    const edited = yield* recordEdit(b, `${b.markdown}\n\nWritten in B.`);
    expect((yield* Effect.flip(acceptSuggestion(edited, forA)))._tag).toBe("DocumentMismatch");
    expect(yield* openDocument(b.id)).toEqual(edited);
    expect(yield* openDocument(a.id)).toEqual(a);
    const accepted = yield* acceptSuggestion(a, forA);
    expect(accepted).toEqual({ ...a, revision: 1, markdown: starter.slice(0, from) + forA.replacement + starter.slice(target.to) });
    expect(yield* openDocument(a.id)).toEqual(accepted);
    expect(yield* openDocument(b.id)).toEqual(edited);
  }).pipe(Effect.provide(services), Effect.provide(FakeSuggestionGenerator)));
});
