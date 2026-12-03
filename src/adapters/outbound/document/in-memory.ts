import { Clock, Effect, Layer } from "effect";
import { DocumentRepository, newestFirst } from "../../../application/ports/document-repository";
import { documentOpening, documentTitle } from "../../../domain/title";
import { DocumentAlreadyExists, DocumentNotFound, RevisionConflict } from "../../../domain/errors";
import type { Document, DocumentId } from "../../../domain/model";

export function makeInMemoryRepository(): typeof DocumentRepository.Service {
  const documents = new Map<DocumentId, { readonly document: Document; readonly savedAt: number }>();
  // The time is read first, so each check and its write stay one uninterrupted step.
  return {
    get: (id) => Effect.suspend(() => {
      const stored = documents.get(id);
      return stored ? Effect.succeed({ ...stored.document }) : Effect.fail(new DocumentNotFound());
    }),
    create: (document) => Effect.flatMap(Clock.currentTimeMillis, savedAt => {
      if (documents.has(document.id)) return Effect.fail(new DocumentAlreadyExists());
      documents.set(document.id, { document: { ...document }, savedAt });
      return Effect.succeed(document);
    }),
    save: (document, expectedRevision, beforeWrite = Effect.void) => Effect.gen(function*() {
      const savedAt = yield* Clock.currentTimeMillis;
      yield* beforeWrite;
      const current = documents.get(document.id)?.document;
      if (!current) return yield* Effect.fail(new DocumentNotFound());
      if (current.revision !== expectedRevision || document.revision <= expectedRevision) return yield* Effect.fail(new RevisionConflict());
      documents.set(document.id, { document: { ...document }, savedAt });
      return document;
    }),
    list: () => Effect.sync(() => Array.from(documents.values(), ({ document: { id, markdown }, savedAt }) => ({
      id, title: documentTitle(markdown), opening: documentOpening(markdown), savedAt,
    })).sort(newestFirst)),
  };
}

export const InMemoryDocumentRepository = Layer.sync(DocumentRepository, makeInMemoryRepository);
