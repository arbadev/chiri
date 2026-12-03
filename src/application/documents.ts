import { Effect } from "effect";
import { applySuggestion, editDocument } from "../domain/document";
import { StaleSuggestion } from "../domain/errors";
import type { Document, DocumentId, Suggestion } from "../domain/model";
import { createDocument } from "./document-library";
import { DocumentRepository } from "./ports/document-repository";

// A new document comes from createDocument, so every id has one source.
export function loadOrCreateDocument(currentId: DocumentId | null, starterMarkdown: string) {
  return Effect.gen(function*() {
    const repository = yield* DocumentRepository;
    const create = () => createDocument(starterMarkdown);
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

export function acceptSuggestion(document: Document, suggestion: Suggestion, stillCurrent = () => true) {
  return Effect.gen(function*() {
    const updated = yield* applySuggestion(document, suggestion);
    const repository = yield* DocumentRepository;
    return yield* repository.save(updated, document.revision,
      Effect.suspend(() => stillCurrent() ? Effect.void : Effect.fail(new StaleSuggestion())));
  });
}
