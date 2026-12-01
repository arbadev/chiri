"use client";

import { Effect, Layer } from "effect";
import { createElement } from "react";
import { EditorSurface } from "../adapters/inbound/editor/editor-surface";
import { BackedUpRecord, lastReadable, makeLocalStorageRepository, readCurrentId, rememberCurrentId, saveRecord, storageIO, tabCheckpoint, withStorageLock } from "../adapters/outbound/document/local-storage";
import { loadOrCreateDocument } from "../application/documents";
import { DocumentRepository } from "../application/ports/document-repository";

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
      const document = yield* lastReadable(storage, getTab);
      return { document, draft: null, recovered: false, unavailable: true, repository, checkpoint: () => Effect.fail(error) };
    })));
  });
}

export function BrowserEditor(props: { starterMarkdown: string; provider: string | null }) {
  return createElement(EditorSurface, { ...props, openDocument: openCurrentDocument });
}
