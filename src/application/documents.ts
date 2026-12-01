import { Effect } from "effect";
import { applySuggestion, editDocument } from "../domain/document";
import { DocumentId, Revision, type Document, type Suggestion } from "../domain/model";
import { DocumentRepository } from "./ports/document-repository";

export function loadOrCreateDocument(currentId: DocumentId | null, starterMarkdown: string) {
  return Effect.gen(function*() {
    const repository = yield* DocumentRepository;
    const create = () => repository.create({
      id: DocumentId.make(crypto.randomUUID()), revision: Revision.make(0), markdown: starterMarkdown,
    });
    return yield* (currentId === null ? create() : repository.get(currentId).pipe(Effect.catchTag("DocumentNotFound", create)));
  });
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
