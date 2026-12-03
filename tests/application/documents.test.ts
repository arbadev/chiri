import { Effect, Layer } from "effect";
import { SecureRandom } from "effect/crypto";
import { expect, test } from "vitest";
import { InMemoryDocumentRepository, makeInMemoryRepository } from "../../src/adapters/outbound/document/in-memory";
import { acceptSuggestion, loadOrCreateDocument, recordEdit, saveMerged } from "../../src/application/documents";
import { DocumentRepository } from "../../src/application/ports/document-repository";
import { carrySuggestion, editDocument } from "../../src/domain/document";
import { RepositoryError, RevisionConflict } from "../../src/domain/errors";
import { document, original, otherId, suggestion } from "../fixtures/eng-2";

test("create at revision zero, reload by id, recover from a dangling id without overwriting an existing document", () => {
  Effect.runSync(Effect.gen(function*() {
    const first = yield* loadOrCreateDocument(null, "# Starter");
    expect(first).toMatchObject({ markdown: "# Starter", revision: 0 });
    expect(yield* loadOrCreateDocument(first.id, "do not replace")).toEqual(first);
    const fresh = yield* loadOrCreateDocument(otherId, "# New starter");
    expect(fresh.id).not.toBe(first.id);
    expect(fresh).toMatchObject({ markdown: "# New starter", revision: 0 });
    expect(yield* loadOrCreateDocument(first.id, "other starter")).toEqual(first);
  }).pipe(Effect.provide(Layer.merge(InMemoryDocumentRepository, SecureRandom.layerWebCrypto))));
});

test("a storage failure when loading is not mistaken for first run", () => {
  const repo = { ...makeInMemoryRepository(), get: () => Effect.fail(new RepositoryError()), create: () => { throw Error("unexpected create"); } };
  const result = loadOrCreateDocument(document.id, "# Starter").pipe(Effect.provide(Layer.succeed(DocumentRepository, repo)), Effect.provide(SecureRandom.layerWebCrypto), Effect.flip);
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

test("accept applies a carried suggestion on top of an edit elsewhere, and never to text other than its original", () => {
  Effect.runSync(Effect.gen(function*() {
    const repo = yield* DocumentRepository;
    yield* repo.create(document);
    const edited = yield* recordEdit(document, `Intro.\n\n${document.markdown}`);
    // The old offsets now cover other text, even when stamped with the current revision.
    expect((yield* Effect.flip(acceptSuggestion(edited, { ...suggestion, baseRevision: edited.revision })))._tag).toBe("StaleSuggestion");
    const from = edited.markdown.indexOf(original), touched = editDocument(edited, edited.markdown.replace("very important", "vital"));
    const passage = { from, to: from + "Deadlines are vital.".length };
    expect((yield* Effect.flip(carrySuggestion(suggestion, touched, passage)))._tag).toBe("StaleSuggestion");
    expect((yield* Effect.flip(acceptSuggestion(touched, { ...suggestion, baseRevision: touched.revision, target: passage })))._tag).toBe("StaleSuggestion");
    expect(yield* repo.get(document.id)).toEqual(edited);
    const accepted = yield* acceptSuggestion(edited, yield* carrySuggestion(suggestion, edited, { from, to: from + original.length }));
    expect(accepted).toEqual({ ...edited, revision: edited.revision + 1, markdown: `Intro.\n\n${document.markdown.replace(original, suggestion.replacement)}` });
    expect(yield* repo.get(document.id)).toEqual(accepted);
  }).pipe(Effect.provide(InMemoryDocumentRepository)));
});

test("an Accept retries from the stored words without the failed proposal", () => {
  const winner = editDocument(document, document.markdown.replace(original, "Another writer's words."));
  let stored = document, merged = document, writes = 0;
  const reads: string[] = [];
  const save = saveMerged(document, {
    mergeRecord(text) { merged = { ...stored, markdown: text }; return true; },
    snapshot: () => ({ markdown: merged.markdown, sync: merged.markdown }),
    proposal() {
      reads.push(merged.markdown);
      const carried = Effect.runSync(Effect.result(carrySuggestion(suggestion, merged, suggestion.target)));
      if (carried._tag === "Failure") return null;
      const markdown = merged.markdown.replace(original, carried.success.replacement);
      return { markdown, sync: markdown };
    },
  }, Effect.sync(() => ({ document: stored, sync: stored.markdown })), () => {
    writes++; stored = winner; return Effect.fail(new RevisionConflict());
  });
  expect(Effect.runSync(Effect.flip(save))._tag).toBe("StaleSuggestion");
  expect(reads).toEqual([document.markdown, winner.markdown]); expect(writes).toBe(1); expect(stored).toBe(winner);
});

test.each(["superseded", "conflict", "confirmed"] as const)("a waiting Accept rechecks at the write: %s", async outcome => {
  const store = makeInMemoryRepository();
  await Effect.runPromise(store.create(document));
  const waiting = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const repo: typeof DocumentRepository.Service = { ...store, save: (doc, rev, check) => Effect.gen(function*() {
    waiting.resolve();
    yield* Effect.promise(() => release.promise);
    return yield* store.save(doc, rev, check);
  }) };
  let current = true;
  const accept = Effect.runPromise(acceptSuggestion(document, suggestion, () => current).pipe(Effect.provideService(DocumentRepository, repo), Effect.result));
  await waiting.promise;
  const winner = editDocument(document, "another writer");
  if (outcome === "superseded") current = false;
  if (outcome === "conflict") await Effect.runPromise(store.save(winner, document.revision));
  release.resolve();
  const result = await accept, stored = await Effect.runPromise(store.get(document.id));
  if (outcome === "confirmed") {
    expect(result).toMatchObject({ success: stored });
    expect(stored.markdown).toBe(document.markdown.replace(suggestion.original, suggestion.replacement));
  } else {
    expect(result).toMatchObject({ failure: { _tag: outcome === "conflict" ? "RevisionConflict" : "StaleSuggestion" } });
    expect(stored).toEqual(outcome === "conflict" ? winner : document);
  }
});

test("an Accept superseded after submission returns the committed revision, not a cancellation", async () => {
  const store = makeInMemoryRepository(), sent = Promise.withResolvers<void>(), acknowledge = Promise.withResolvers<void>();
  await Effect.runPromise(store.create(document));
  const repo: typeof DocumentRepository.Service = { ...store, save: (doc, rev, check) => Effect.gen(function*() {
    const saved = yield* store.save(doc, rev, check);
    sent.resolve();
    yield* Effect.promise(() => acknowledge.promise);
    return saved;
  }) };
  let current = true;
  const accept = Effect.runPromise(acceptSuggestion(document, suggestion, () => current).pipe(Effect.provideService(DocumentRepository, repo)));
  await sent.promise;
  current = false;
  acknowledge.resolve();
  const ack = await accept;
  expect(ack).toEqual(await Effect.runPromise(store.get(document.id)));
  const draft = await Effect.runPromise(recordEdit(ack, "my subsequent typing").pipe(Effect.provideService(DocumentRepository, store)));
  expect(draft.revision).toBe(document.revision + 2);
  expect(await Effect.runPromise(store.get(document.id))).toEqual(draft);
});

test("a document made for a missing current one takes its id from SecureRandom, the source of every new document's id", () => {
  const sevens = SecureRandom.make(size => new Uint8Array(size).fill(7));
  const made = Effect.runSync(loadOrCreateDocument(otherId, "# Starter").pipe(
    Effect.provide(Layer.merge(InMemoryDocumentRepository, Layer.succeed(SecureRandom.SecureRandom, sevens)))));
  expect(made).toMatchObject({ id: "07070707-0707-4707-8707-070707070707", markdown: "# Starter", revision: 0 });
});
