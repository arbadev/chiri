"use client";

import { Effect, Layer } from "effect";
import { createElement } from "react";
import { EditorSurface } from "../adapters/inbound/editor/editor-surface";
import { BackedUpRecord, makeLocalStorageRepository, readCurrentId, rememberCurrentId, storageIO, tabCheckpoint, withStorageLock } from "../adapters/outbound/document/local-storage";
import { loadOrCreateDocument } from "../application/documents";
import { DocumentRepository } from "../application/ports/document-repository";

export function openCurrentDocument(starter: string, getStorage = () => window.localStorage, getTab = () => window.sessionStorage) {
  return withStorageLock("chiri:current-document", Effect.gen(function*() {
    const storage = yield* storageIO(getStorage);
    const repository = Layer.succeed(DocumentRepository, makeLocalStorageRepository(storage));
    const current = yield* readCurrentId(storage);
    const loaded = yield* loadOrCreateDocument(current.id, starter).pipe(
      Effect.map(document => ({ document, recovered: current.recovered })),
      Effect.catchIf(error => error instanceof BackedUpRecord, () => loadOrCreateDocument(null, starter).pipe(
        Effect.map(document => ({ document, recovered: true })),
      )),
      Effect.provide(repository),
    );
    if (current.id !== loaded.document.id) yield* rememberCurrentId(storage, loaded.document.id);
    const tab = tabCheckpoint(yield* storageIO(getTab), loaded.document.id);
    const { draft, recovered } = yield* tab.read;
    return { ...loaded, recovered: recovered || loaded.recovered, draft, checkpoint: tab.write, repository };
  }));
}

export function BrowserEditor(props: { starterMarkdown: string; provider: string | null }) {
  return createElement(EditorSurface, { ...props, openDocument: openCurrentDocument });
}
