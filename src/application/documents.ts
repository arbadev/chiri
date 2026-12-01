import { Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import { applySuggestion, editDocument } from "../domain/document";
import { DocumentId, Revision, type Document, type Suggestion } from "../domain/model";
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

export function loadOrCreateDocument(currentId: DocumentId | null, starterMarkdown: string) {
  return currentId === null ? createDocument(starterMarkdown)
    : openDocument(currentId).pipe(Effect.catchTag("DocumentNotFound", () => createDocument(starterMarkdown)));
}

export function recordEdit(document: Document, markdown: string) {
  return Effect.gen(function*() {
    const repository = yield* DocumentRepository;
    const edited = editDocument(document, markdown);
    return edited === document ? document : yield* repository.save(edited, document.revision);
  });
}

export function acceptSuggestion(document: Document, suggestion: Suggestion) {
  return Effect.gen(function*() {
    const updated = yield* applySuggestion(document, suggestion);
    const repository = yield* DocumentRepository;
    return yield* repository.save(updated, document.revision);
  });
}
