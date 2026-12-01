import { Effect, Layer } from "effect";
import { expect, test } from "vitest";
import { InMemoryDocumentRepository, makeInMemoryRepository } from "../../src/adapters/outbound/document/in-memory";
import { acceptSuggestion, loadOrCreateDocument, recordEdit } from "../../src/application/documents";
import { DocumentRepository } from "../../src/application/ports/document-repository";
import { RepositoryError } from "../../src/domain/errors";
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
