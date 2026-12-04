import { Clock, Effect, Layer } from "effect";
import { DocumentRepository, newestFirst } from "../../../application/ports/document-repository";
import { documentOpening, documentTitle } from "../../../domain/title";
import { DocumentAlreadyExists, DocumentNotFound, RevisionConflict } from "../../../domain/errors";
import type { Document, DocumentId } from "../../../domain/model";

export function makeInMemoryRepository(): typeof DocumentRepository.Service {
  const documents = new Map<DocumentId, { readonly document: Document; readonly savedAt: number; readonly sync: string | null }>();
  // The time is read first, so each check and its write stay one uninterrupted step.
  return {
    get: (id) => Effect.suspend(() => {
      const stored = documents.get(id);
      return stored ? Effect.succeed({ ...stored.document }) : Effect.fail(new DocumentNotFound());
    }),
    getEntry: (id) => Effect.suspend(() => {
      const stored = documents.get(id);
      return stored ? Effect.succeed({ document: { ...stored.document }, sync: stored.sync }) : Effect.fail(new DocumentNotFound());
    }),
    create: (document) => Effect.flatMap(Clock.currentTimeMillis, savedAt => {
      if (documents.has(document.id)) return Effect.fail(new DocumentAlreadyExists());
      documents.set(document.id, { document: { ...document }, savedAt, sync: null });
      return Effect.succeed(document);
    }),
    save: (document, expectedRevision, beforeWrite = Effect.void) => Effect.gen(function*() {
      const savedAt = yield* Clock.currentTimeMillis;
      yield* beforeWrite;
      const current = documents.get(document.id);
      if (!current) return yield* Effect.fail(new DocumentNotFound());
      // Text alone never replaces a document that has a history.
      if (current.document.revision !== expectedRevision || document.revision !== expectedRevision + 1 || current.sync !== null) {
        return yield* Effect.fail(new RevisionConflict());
      }
      documents.set(document.id, { document: { ...document }, savedAt, sync: null });
      return document;
    }),
    saveEntry: (document, sync, expectedRevision) => Effect.gen(function*() {
      const now = yield* Clock.currentTimeMillis, current = documents.get(document.id);
      if (!current) return yield* Effect.fail(new DocumentNotFound());
      const first = document.revision === expectedRevision && current.sync === null && document.markdown === current.document.markdown;
      if (current.document.revision !== expectedRevision || (document.revision !== expectedRevision + 1 && !first)) return yield* Effect.fail(new RevisionConflict());
      documents.set(document.id, { document: { ...document }, savedAt: first ? current.savedAt : now, sync });
      return document;
    }),
    list: () => Effect.sync(() => Array.from(documents.values(), ({ document: { id, markdown }, savedAt }) => ({
      id, title: documentTitle(markdown), opening: documentOpening(markdown), savedAt,
    })).sort(newestFirst)),
  };
}

export const InMemoryDocumentRepository = Layer.sync(DocumentRepository, makeInMemoryRepository);
