"use client";

import { Effect, Layer, Option, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { createElement } from "react";
import { makeInMemoryRepository } from "../adapters/outbound/document/in-memory";
import { EditorSurface } from "../adapters/inbound/editor/editor-surface";
import { BackedUpRecord, lastReadable, makeLocalStorageRepository, readCurrentId, rememberCurrentId, saveRecord, storageIO, tabCheckpoint, withStorageLock } from "../adapters/outbound/document/local-storage";
import { loadOrCreateDocument } from "../application/documents";
import { DocumentRepository } from "../application/ports/document-repository";
import { Document, DocumentId, Revision } from "../domain/model";

export function openCurrentDocument(starter: string, getStorage = () => window.localStorage, getTab = () => window.sessionStorage) {
  return Effect.gen(function*() {
    const storage = yield* storageIO(getStorage);
    const repository = Layer.succeed(DocumentRepository, makeLocalStorageRepository(storage));
    return yield* withStorageLock("chiri:current-document", Effect.gen(function*() {
      const current = yield* readCurrentId(storage), scratch = yield* storageIO(getTab);
      const prior = current.id && tabCheckpoint(scratch, current.id);
      const { draft, recovered } = prior ? yield* prior.read : { draft: null, recovered: false };
      const fallback = draft?.markdown ?? starter;
      const loaded = yield* loadOrCreateDocument(current.id, fallback).pipe(
        Effect.map(document => ({ document, recovered: current.recovered || recovered })),
        Effect.catchIf(error => error instanceof BackedUpRecord, () => loadOrCreateDocument(null, fallback).pipe(
          Effect.map(document => ({ document, recovered: true })),
        )),
        Effect.provide(repository),
      );
      const rotated = current.id !== loaded.document.id;
      if (rotated) {
        yield* rememberCurrentId(storage, loaded.document.id);
        if (prior && draft) yield* prior.write(null);
      }
      return { ...loaded, draft: rotated ? null : draft, checkpoint: tabCheckpoint(scratch, loaded.document.id).write,
        saveOnLeave: saveRecord.bind(null, storage), repository, unavailable: false };
    })).pipe(Effect.catchTag("RepositoryError", error => Effect.gen(function*() {
      const readable = yield* lastReadable(storage, getTab);
      return { ...readable, recovered: false, unavailable: true, repository, checkpoint: () => Effect.fail(error) };
    })));
  });
}

// With no readable pointer, only this tab's single, valid checkpoint has an unambiguous owner.
function strandedDraft(getStorage: () => Storage, getTab: () => Storage) {
  return storageIO(() => {
    try { getStorage().getItem("chiri:current-document"); return null; } catch { /* The pointer is blocked. */ }
    const tab = getTab();
    const keys = Array.from({ length: tab.length }, (_, i) => tab.key(i)).filter(key => key?.startsWith("chiri:pending:") && key.split(":").length === 3);
    if (keys.length !== 1) return null;
    const key = keys[0]!;
    const draft = Option.getOrNull(Schema.decodeUnknownOption(Schema.fromJsonString(Document))(tab.getItem(key)));
    return draft && key === `chiri:pending:${draft.id}` ? draft : null;
  }).pipe(Effect.orElseSucceed(() => null));
}

export function openSessionDocument(starter: string, getStorage = () => window.localStorage, getTab = () => window.sessionStorage) {
  return Effect.gen(function*() {
    const stored = yield* openCurrentDocument(starter, getStorage, getTab).pipe(Effect.catchTag("RepositoryError", () => Effect.succeed(null)));
    if (stored && !stored.unavailable) return stored;
    // Keep any readable draft, but never write through a denied lock or overwrite a damaged record.
    const memory = makeInMemoryRepository();
    const draft = stored ? stored.draft : yield* strandedDraft(getStorage, getTab);
    const document = yield* memory.create(stored?.document ?? draft ?? {
      id: DocumentId.make(SecureRandom.uuidV4Unsafe()), revision: Revision.make(0), markdown: starter,
    });
    return { document, draft, repository: Layer.succeed(DocumentRepository, memory),
      unavailable: true, recovered: false, checkpoint: () => Effect.void };
  });
}

// The layer createDocument, listDocuments and openDocument run in: this browser's storage, or memory that lasts as long as
// the returned value (keep one per page) when storage cannot be reached or locked, or takes no write while it holds no
// document. Like the page, a full store keeps serving its documents. That memory is not openSessionDocument's: an editor
// opened by id must load through this layer to see the library's documents.
export function openDocumentLibrary(getStorage = () => window.localStorage) {
  const library = (repository: typeof DocumentRepository.Service, unavailable: boolean) =>
    ({ layer: Layer.merge(Layer.succeed(DocumentRepository, repository), SecureRandom.layerWebCrypto), unavailable });
  return withStorageLock("chiri:documents", Effect.gen(function*() {
    const storage = yield* storageIO(getStorage), repository = makeLocalStorageRepository(storage);
    const writes = yield* storageIO(() => { storage.setItem("chiri:probe", ""); storage.removeItem("chiri:probe"); })
      .pipe(Effect.as(true), Effect.orElseSucceed(() => false));
    return writes || (yield* repository.list()).length > 0 ? repository : null;
  })).pipe(
    Effect.orElseSucceed(() => null),
    Effect.map(repository => repository ? library(repository, false) : library(makeInMemoryRepository(), true)),
  );
}

export function BrowserEditor(props: { starterMarkdown: string; provider: string | null }) {
  return createElement(EditorSurface, { ...props, openDocument: openSessionDocument });
}
