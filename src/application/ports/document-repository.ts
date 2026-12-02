import { Context, type Effect } from "effect";
import type { DocumentAlreadyExists, DocumentNotFound, RepositoryError, RevisionConflict } from "../../domain/errors";
import type { Document, DocumentId, Revision } from "../../domain/model";

export interface DocumentSummary {
  readonly id: DocumentId;
  readonly title: string | null;
  // The first words after the title (documentOpening), which tell an untitled document apart; "" when nothing follows it.
  readonly opening: string;
  // Unix milliseconds from the Clock; null for a record saved before save times were kept.
  readonly savedAt: number | null;
}

// Newest save first; documents with no save time last.
export const newestFirst = (a: DocumentSummary, b: DocumentSummary) => (b.savedAt ?? -1) - (a.savedAt ?? -1);

export class DocumentRepository extends Context.Service<DocumentRepository, {
  readonly get: (id: DocumentId) => Effect.Effect<Document, DocumentNotFound | RepositoryError>;
  readonly create: (document: Document) => Effect.Effect<Document, DocumentAlreadyExists | RepositoryError>;
  readonly save: (document: Document, expectedRevision: Revision) => Effect.Effect<Document, RevisionConflict | DocumentNotFound | RepositoryError>;
  readonly list: () => Effect.Effect<ReadonlyArray<DocumentSummary>, RepositoryError>;
}>()("chiri/DocumentRepository") {}
