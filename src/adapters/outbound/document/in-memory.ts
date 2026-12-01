import { Effect, Layer } from "effect";
import { DocumentRepository } from "../../../application/ports/document-repository";
import { DocumentAlreadyExists, DocumentNotFound, RevisionConflict } from "../../../domain/errors";
import type { Document, DocumentId } from "../../../domain/model";

export function makeInMemoryRepository(): typeof DocumentRepository.Service {
  const documents = new Map<DocumentId, Document>();
  return {
    get: (id) => Effect.suspend(() => {
      const document = documents.get(id);
      return document ? Effect.succeed({ ...document }) : Effect.fail(new DocumentNotFound());
    }),
    create: (document) => Effect.suspend(() => {
      if (documents.has(document.id)) return Effect.fail(new DocumentAlreadyExists());
      documents.set(document.id, { ...document });
      return Effect.succeed(document);
    }),
    save: (document, expectedRevision) => Effect.suspend((): ReturnType<typeof DocumentRepository.Service.save> => {
      const current = documents.get(document.id);
      if (!current) return Effect.fail(new DocumentNotFound());
      if (current.revision !== expectedRevision || document.revision <= expectedRevision) return Effect.fail(new RevisionConflict());
      documents.set(document.id, { ...document });
      return Effect.succeed(document);
    }),
  };
}

export const InMemoryDocumentRepository = Layer.sync(DocumentRepository, makeInMemoryRepository);
