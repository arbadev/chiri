import { Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import { DocumentId, Revision } from "../domain/model";
import { DocumentRepository } from "./ports/document-repository";

export function createDocument(markdown = "") {
  return Effect.gen(function*() {
    const id = DocumentId.make(yield* (yield* SecureRandom.SecureRandom).uuidV4());
    return yield* (yield* DocumentRepository).create({ id, revision: Revision.make(0), markdown });
  });
}

export function listDocuments() {
  return Effect.flatMap(DocumentRepository, repository => repository.list());
}

// A missing document fails with DocumentNotFound; it is never created here.
export function openDocument(id: DocumentId) {
  return Effect.flatMap(DocumentRepository, repository => repository.get(id));
}
