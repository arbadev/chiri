import { Context, type Effect } from "effect";
import type { DocumentAlreadyExists, DocumentNotFound, RepositoryError, RevisionConflict } from "../../domain/errors";
import type { Document, DocumentId, Revision } from "../../domain/model";

export class DocumentRepository extends Context.Service<DocumentRepository, {
  readonly get: (id: DocumentId) => Effect.Effect<Document, DocumentNotFound | RepositoryError>;
  readonly create: (document: Document) => Effect.Effect<Document, DocumentAlreadyExists | RepositoryError>;
  readonly save: (document: Document, expectedRevision: Revision) => Effect.Effect<Document, RevisionConflict | DocumentNotFound | RepositoryError>;
}>()("chiri/DocumentRepository") {}
