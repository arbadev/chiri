import { readFileSync } from "node:fs";
import { Effect, Layer, Schema } from "effect";
import { TestClock } from "effect/testing";
import { expect, test } from "vitest";
import { InMemoryDocumentRepository, makeInMemoryRepository } from "../../src/adapters/outbound/document/in-memory";
import { FakeSuggestionGenerator } from "../../src/adapters/outbound/suggestion/fake";
import { acceptSuggestion, createDocument, listDocuments, loadOrCreateDocument, openDocument, recordEdit } from "../../src/application/documents";
import { DocumentRepository } from "../../src/application/ports/document-repository";
import { requestSuggestion } from "../../src/application/request-suggestion";
import { RepositoryError } from "../../src/domain/errors";
import { DocumentId } from "../../src/domain/model";
import { document, otherId, suggestion } from "../fixtures/eng-2";

test("create at revision zero, reload by id, recover from a dangling id without overwriting an existing document", () => {
  Effect.runSync(Effect.gen(function*() {
    const first = yield* loadOrCreateDocument(null, "# Starter");
    expect(first).toMatchObject({ markdown: "# Starter", revision: 0 });
    expect(yield* loadOrCreateDocument(first.id, "do not replace")).toEqual(first);
    const fresh = yield* loadOrCreateDocument(otherId, "# New starter");
    expect(fresh.id).not.toBe(first.id);
    expect(fresh).toMatchObject({ markdown: "# New starter", revision: 0 });
    expect(yield* loadOrCreateDocument(first.id, "other starter")).toEqual(first);
  }).pipe(Effect.provide(InMemoryDocumentRepository)));
});

test("a storage failure when loading is not mistaken for first run", () => {
  const repo = { ...makeInMemoryRepository(), get: () => Effect.fail(new RepositoryError()), create: () => { throw Error("unexpected create"); } };
  const result = loadOrCreateDocument(document.id, "# Starter").pipe(Effect.provide(Layer.succeed(DocumentRepository, repo)), Effect.flip);
  expect(Effect.runSync(result)._tag).toBe("RepositoryError");
});

test("edit, accept and concurrent writes all use the expected revision; a failed save never loses the latest text", () => {
  Effect.runSync(Effect.gen(function*() {
    const repo = yield* DocumentRepository;
    yield* repo.create(document);
    expect(yield* recordEdit(document, document.markdown)).toBe(document);
    expect((yield* Effect.flip(acceptSuggestion(document, { ...suggestion, documentId: otherId })))._tag).toBe("DocumentMismatch");
    const accepted = yield* acceptSuggestion(document, suggestion);
    expect(accepted.revision).toBe(4);
    expect(accepted.markdown).toBe(document.markdown.replace(suggestion.original, suggestion.replacement));
    expect(yield* repo.get(document.id)).toEqual(accepted);
    expect((yield* Effect.flip(acceptSuggestion(accepted, suggestion)))._tag).toBe("StaleSuggestion");
    expect((yield* Effect.flip(recordEdit(document, "late edit")))._tag).toBe("RevisionConflict");
    expect((yield* Effect.flip(acceptSuggestion(document, suggestion)))._tag).toBe("RevisionConflict");
    expect(yield* repo.get(document.id)).toEqual(accepted);
    const edited = yield* recordEdit(accepted, "new paragraph");
    expect(edited).toEqual({ ...accepted, markdown: "new paragraph", revision: 5 });
    expect(yield* repo.get(document.id)).toEqual(edited);
  }).pipe(Effect.provide(InMemoryDocumentRepository)));
});

const inMemory = <A, E>(program: Effect.Effect<A, E, DocumentRepository>) =>
  Effect.runPromise(program.pipe(Effect.provide(InMemoryDocumentRepository), Effect.provide(TestClock.layer())));

test("create starts an empty document, or one from given Markdown, each with a new id at revision zero; list shows the newest first", () => inMemory(Effect.gen(function*() {
  const empty = yield* createDocument();
  expect(empty).toMatchObject({ markdown: "", revision: 0 });
  expect(Schema.is(DocumentId)(empty.id)).toBe(true);
  yield* TestClock.adjust("1 second");
  const starter = yield* createDocument("# Starter\n\nSome text.");
  expect(starter).toMatchObject({ markdown: "# Starter\n\nSome text.", revision: 0 });
  expect(starter.id).not.toBe(empty.id);
  expect(yield* listDocuments()).toEqual([{ id: starter.id, title: "Starter", savedAt: 1000 }, { id: empty.id, title: null, savedAt: 0 }]);
  expect(yield* openDocument(empty.id)).toEqual(empty);
  expect(yield* openDocument(starter.id)).toEqual(starter);
})));

test("opening a missing document is DocumentNotFound and creates nothing", () => inMemory(Effect.gen(function*() {
  expect((yield* Effect.flip(openDocument(otherId)))._tag).toBe("DocumentNotFound");
  expect(yield* listDocuments()).toEqual([]);
  expect((yield* Effect.flip(openDocument(otherId)))._tag).toBe("DocumentNotFound");
})));

test("a suggestion requested for document A is refused in document B, applies to A while its revision is unchanged, and goes stale after", () => {
  const starter = readFileSync("src/content/starter.md", "utf8");
  const from = starter.indexOf("We are able"), target = { from, to: starter.indexOf("\n\n", from) };
  return Effect.runPromise(Effect.gen(function*() {
    // Same starter, so the same text and revision: only the id tells the documents apart.
    const a = yield* createDocument(starter), b = yield* createDocument(starter);
    const ask = (doc: typeof a) => requestSuggestion({ documentId: doc.id, baseRevision: doc.revision, markdown: doc.markdown, target, instruction: "Improve", history: [] });
    const forA = yield* ask(a);
    expect(forA).toMatchObject({ documentId: a.id, baseRevision: 0 });
    expect((yield* Effect.flip(acceptSuggestion(b, forA)))._tag).toBe("DocumentMismatch");
    expect(yield* openDocument(b.id)).toEqual(b);
    expect(yield* openDocument(a.id)).toEqual(a);
    const accepted = yield* acceptSuggestion(a, forA);
    expect(accepted).toEqual({ ...a, revision: 1, markdown: starter.slice(0, from) + forA.replacement + starter.slice(target.to) });
    expect(yield* openDocument(a.id)).toEqual(accepted);
    expect(yield* openDocument(b.id)).toEqual(b);
    expect((yield* Effect.flip(acceptSuggestion(accepted, forA)))._tag).toBe("StaleSuggestion");

    // A suggestion for B goes stale once B changes, and an outdated copy of B cannot overwrite the newer revision.
    const forB = yield* ask(b);
    const edited = yield* recordEdit(b, `${b.markdown}\n\nA line written after asking.`);
    expect((yield* Effect.flip(acceptSuggestion(edited, forB)))._tag).toBe("StaleSuggestion");
    expect((yield* Effect.flip(acceptSuggestion(b, forB)))._tag).toBe("RevisionConflict");
    expect(yield* openDocument(b.id)).toEqual(edited);
    expect(yield* openDocument(a.id)).toEqual(accepted);
  }).pipe(Effect.provide(InMemoryDocumentRepository), Effect.provide(FakeSuggestionGenerator)));
});
