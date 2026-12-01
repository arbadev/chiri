import { Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import { DocumentId, Revision } from "../domain/model";
import { DocumentRepository } from "./ports/document-repository";

// getRandomValues also works where crypto.randomUUID is missing, such as a page served over plain HTTP.
export function createDocument(markdown = "") {
  return Effect.flatMap(DocumentRepository, repository => repository.create({
    id: DocumentId.make(SecureRandom.uuidV4Unsafe()), revision: Revision.make(0), markdown,
  }));
}

export function listDocuments() {
  return Effect.flatMap(DocumentRepository, repository => repository.list());
}

// A missing document fails with DocumentNotFound; it is never created here.
export function openDocument(id: DocumentId) {
  return Effect.flatMap(DocumentRepository, repository => repository.get(id));
}
