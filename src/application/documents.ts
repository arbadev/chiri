import { Effect } from "effect";
import { applySuggestion, editDocument } from "../domain/document";
import { RepositoryError, RevisionConflict, StaleSuggestion } from "../domain/errors";
import type { Document, DocumentId, Suggestion } from "../domain/model";
import { createDocument } from "./document-library";
import { DocumentRepository } from "./ports/document-repository";

// Sync bytes stay outside Document: ordinary domain edits must never copy an obsolete sync record onto new text.
export type SyncEntry = { readonly document: Document; readonly sync: string | null };
export type SyncSnapshot = { readonly markdown: string; readonly sync: string };
export type SyncHistory = { snapshot(): SyncSnapshot; mergeRecord(record: string): boolean; proposal?(): SyncSnapshot | null; confirmed?(): void };

export interface SyncStore {
  backup(draft?: { markdown: string; sync?: string }): Effect.Effect<void, RepositoryError>;
  adopt(history: SyncHistory, local: (() => SyncSnapshot) | null, current: () => boolean): Effect.Effect<Document, RepositoryError>;
  save(base: Document, history: SyncHistory, current: () => boolean, exit: boolean): Effect.Effect<Document, RepositoryError | RevisionConflict | StaleSuggestion>;
}

// Normal writes hold the document lock; an exit uses its own durable key. A newer revision is a base, not a veto.
export function saveMerged(base: Document, history: SyncHistory, read: Effect.Effect<SyncEntry, RepositoryError>,
  write: (next: Document, sync: string, prior: SyncEntry) => Effect.Effect<void, RevisionConflict | RepositoryError>,
  current = () => true) {
  const attempt = Effect.gen(function*() {
    if (!current()) return yield* Effect.fail(new StaleSuggestion());
    const prior = yield* read;
    if (!current()) return yield* Effect.fail(new StaleSuggestion());
    if (prior.document.id !== base.id || !prior.sync || !history.mergeRecord(prior.sync)) return yield* Effect.fail(new RevisionConflict());
    // Rebuild a proposal only after this attempt's stored history (and any closing tabs) has been merged.
    const candidate = history.proposal ? history.proposal() : history.snapshot();
    if (!candidate || !current()) return yield* Effect.fail(new StaleSuggestion());
    const { markdown, sync } = candidate;
    if (sync === prior.sync) { history.confirmed?.(); return prior.document; }
    const next = editDocument(prior.document, markdown);
    yield* write(next, sync, prior);
    history.confirmed?.(); // Still inside the write lock: a later edit or dismissal cannot slip between confirmation and display.
    return next;
  });
  // A changed compare-and-save must re-read and merge; never force a fourth write.
  return Effect.gen(function*() {
    for (let i = 0; i < 2; i++) {
      const result = yield* Effect.result(attempt);
      if (result._tag === "Success") return result.success;
      if (result.failure._tag !== "RevisionConflict") return yield* Effect.fail(result.failure);
    }
    return yield* attempt;
  });
}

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
