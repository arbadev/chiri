"use client";

import { Effect, Layer, Option, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { usePathname } from "next/navigation";
import { createElement } from "react";
import { makeHttpRepository } from "../adapters/outbound/document/http";
import { makeInMemoryRepository } from "../adapters/outbound/document/in-memory";
import { EditorSurface } from "../adapters/inbound/editor/editor-surface";
import {
  BackedUpRecord, lastOpened, lastReadable, makeLocalStorageRepository, readableAt, readCurrentId, rememberCurrentId,
  saveRecord, storageIO, strandedDraft, tabCheckpoint, withStorageLock,
} from "../adapters/outbound/document/local-storage";
import { createDocument, listDocuments, openDocument } from "../application/document-library";
import { loadOrCreateDocument } from "../application/documents";
import { DocumentRepository } from "../application/ports/document-repository";
import { DocumentNotFound, RepositoryError } from "../domain/errors";
import { Document, DocumentId } from "../domain/model";

type Repository = typeof DocumentRepository.Service;
// New documents take their ids from one source, the use cases' SecureRandom; suggestion ids are made apart
// (request-suggestion.ts says why).
const withIds = (repository: Repository) => Layer.merge(Layer.succeed(DocumentRepository, repository), SecureRandom.layerWebCrypto);
const decodeId = Schema.decodeUnknownOption(DocumentId);

// Without `at`: the document this browser had open last, or a new one from the starter. With `at`: that document, which
// becomes the one this browser had open last; it is never created, so a missing record is DocumentNotFound.
export function openCurrentDocument(starter: string, getStorage = () => window.localStorage, getTab = () => window.sessionStorage, at?: DocumentId) {
  return Effect.gen(function*() {
    const storage = yield* storageIO(getStorage);
    const repository = withIds(makeLocalStorageRepository(storage));
    return yield* withStorageLock("chiri:current-document", Effect.gen(function*() {
      const current = yield* readCurrentId(storage), scratch = yield* storageIO(getTab);
      const id = at ?? current.id;
      const prior = id && tabCheckpoint(scratch, id);
      const { draft, recovered } = prior ? yield* prior.read : { draft: null, recovered: false };
      const fallback = draft?.markdown ?? starter;
      const loaded = yield* Effect.gen(function*() {
        const document = at ? yield* openDocument(at) : yield* loadOrCreateDocument(id, fallback);
        return { document, recovered: (!at && current.recovered) || recovered };
      }).pipe(
        // A damaged record gives way to a new document for the one this browser had open last, or to rescue this tab's
        // draft; any other address with one opens nothing, so following a link to it never makes documents.
        Effect.catchIf(error => error instanceof BackedUpRecord && (!at || draft !== null || current.id === at), () => createDocument(fallback).pipe(
          Effect.map(document => ({ document, recovered: true })),
        )),
        Effect.provide(repository),
      );
      if (current.id !== loaded.document.id) yield* rememberCurrentId(storage, loaded.document.id);
      const rotated = id !== loaded.document.id;
      if (rotated && prior && draft) yield* prior.write(null);
      return { ...loaded, draft: rotated ? null : draft, checkpoint: tabCheckpoint(scratch, loaded.document.id).write,
        saveOnLeave: saveRecord.bind(null, storage), repository, unavailable: false };
    })).pipe(Effect.catchTag("RepositoryError", error => Effect.gen(function*() {
      const readable = yield* (at ? readableAt(at, () => storage, getTab) : lastReadable(storage, getTab));
      return { ...readable, recovered: false, unavailable: true, repository, checkpoint: () => Effect.fail(error) };
    })));
  });
}

// Where a page keeps its documents, chosen once: this browser's storage, or one memory the editor and the library share.
// root: the starter only that memory holds, which the root reopens for as long as the page lives.
type Page = { readonly memory: Repository; readonly unavailable: boolean; root?: DocumentId };

// The returned address is where the document opens from now on; null keeps the root's, for a document only this page
// holds, which no address would find after a reload.
export function openSessionDocument(starter: string, getStorage = () => window.localStorage, getTab = () => window.sessionStorage,
  page: Page = { memory: makeInMemoryRepository(), unavailable: false }, at?: DocumentId) {
  return Effect.gen(function*() {
    const memory = withIds(page.memory);
    const inMemory = (document: Document, draft: Document | null, address: DocumentId | null) =>
      ({ document, draft, address, repository: memory, unavailable: true, recovered: false, checkpoint: () => Effect.void });
    // A document this page keeps in memory opens as this page left it.
    const kept = at ? yield* Effect.option(openDocument(at).pipe(Effect.provide(memory))) : Option.none<Document>();
    if (Option.isSome(kept)) return inMemory(kept.value, null, kept.value.id);
    const stored = page.unavailable ? null
      : yield* openCurrentDocument(starter, getStorage, getTab, at).pipe(Effect.catchTag("RepositoryError", () => Effect.succeed(null)));
    if (stored && !stored.unavailable) return { ...stored, address: stored.document.id };
    // Keep any readable draft, but never write through a denied lock or overwrite a damaged record.
    const readable = !page.unavailable ? stored : yield* (at ? readableAt(at, getStorage, getTab)
      : Effect.flatMap(storageIO(getStorage), storage => lastReadable(storage, getTab))).pipe(Effect.orElseSucceed(() => null));
    const draft = readable ? readable.draft : at ? null : yield* strandedDraft(getStorage, getTab);
    const seed = readable?.document ?? draft;
    // Nothing to open: the address has no document, or this browser refuses its storage and the page cannot tell.
    if (at && !seed) return yield* Effect.fail((yield* Effect.isSuccess(storageIO(getStorage))) ? new DocumentNotFound() : new RepositoryError());
    if (seed) {
      // This page's own copy wins over what storage or the tab still holds, as at an address.
      const held = yield* Effect.option(page.memory.get(seed.id));
      return Option.isSome(held) ? inMemory(held.value, null, seed.id) : inMemory(yield* page.memory.create(seed), draft, seed.id);
    }
    const root = page.root === undefined ? Option.none<Document>() : yield* Effect.option(page.memory.get(page.root));
    const document = Option.isSome(root) ? root.value : yield* createDocument(starter).pipe(Effect.provide(memory));
    page.root = document.id;
    return inMemory(document, null, null);
  });
}

// The layer createDocument, listDocuments and openDocument run in: this browser's storage, or the given memory when
// storage cannot be reached or locked, or takes no write while it holds no document. Like the page, a full store keeps
// serving its documents.
export function openDocumentLibrary(getStorage = () => window.localStorage, memory = makeInMemoryRepository()) {
  return withStorageLock("chiri:documents", Effect.gen(function*() {
    const storage = yield* storageIO(getStorage), repository = makeLocalStorageRepository(storage);
    const writes = yield* Effect.isSuccess(storageIO(() => { storage.setItem("chiri:probe", ""); storage.removeItem("chiri:probe"); }));
    return writes || (yield* repository.list()).length > 0 ? repository : null;
  })).pipe(
    Effect.orElseSucceed(() => null),
    Effect.map(repository => ({ layer: withIds(repository ?? memory), unavailable: !repository })),
  );
}

// The page chooses once, by the library's rule, for every document it opens or creates.
let page: Promise<Page & { readonly layer: Layer.Layer<DocumentRepository | SecureRandom.SecureRandom> }> | undefined;
function thisPage() {
  if (!page) {
    const memory = makeInMemoryRepository();
    page = Effect.runPromise(openDocumentLibrary(undefined, memory).pipe(Effect.map(library => ({ ...library, memory }))));
  }
  return page;
}

const openAt = (starter: string, at: string | null) => Effect.flatMap(Effect.promise(thisPage), page => {
  if (at === null) return openSessionDocument(starter, undefined, undefined, page);
  const id = decodeId(at);
  return Option.isSome(id) ? openSessionDocument(starter, undefined, undefined, page, id.value) : Effect.fail(new DocumentNotFound());
});
// A full store refuses a new document; the page then keeps it in memory, as it does any document it cannot store.
const newDocument = (markdown?: string) => Effect.flatMap(Effect.promise(thisPage), page => createDocument(markdown).pipe(
  Effect.provide(page.layer), Effect.catch(() => createDocument(markdown).pipe(Effect.provide(withIds(page.memory))))));
// The documents the slip lists: the page's library, where New document makes them.
const documents = () => Effect.flatMap(Effect.promise(thisPage), page => listDocuments().pipe(Effect.provide(page.layer)));
// The native History API: switching documents renders no route, so the editor decides when a document has been left.
const go = (to: string | null, replace: boolean) => window.history[replace ? "replaceState" : "pushState"](null, "", to === null ? "/" : `/d/${to}`);
// `/d/<documentId>` is a document's address; `/` opens the one this browser had open last.
const addressIn = (pathname: string) => /^\/d\/([^/]+)$/.exec(pathname)?.[1] ?? null;
const here = () => addressIn(window.location.pathname);

const sharedLayer = withIds(makeHttpRepository());
const sharedKey = "chiri:shared-current";
const lastShared = () => lastOpened(undefined, sharedKey);
const sharedTab = (id: DocumentId) => storageIO(() => tabCheckpoint(window.sessionStorage, id, "chiri:shared-pending:"));
function openShared(starter: string, at: string | null, current: () => boolean) {
  const open = Effect.gen(function*() {
    const id = Option.getOrNull(decodeId((at ?? lastShared())?.toLowerCase()));
    if (at !== null && !id) return yield* Effect.fail(new DocumentNotFound());
    const empty = { draft: null, recovered: false };
    const { draft, recovered } = id ? yield* sharedTab(id).pipe(Effect.flatMap(tab => tab.read), Effect.orElseSucceed(() => empty)) : empty;
    // With a pending draft even the root must not replace a missing document with a starter.
    const document = id && (at !== null || draft) ? yield* openDocument(id).pipe(
      Effect.mapError(error => ({ _tag: error._tag, draft: draft?.markdown ?? null })),
    ) : yield* loadOrCreateDocument(id, starter);
    // The next address may already have opened while this response was on the wire.
    if (current()) yield* storageIO(() => window.localStorage).pipe(Effect.flatMap(storage => rememberCurrentId(storage, document.id, sharedKey)), Effect.ignore);
    return { document, draft, recovered, repository: sharedLayer, unavailable: false, address: document.id,
      checkpoint: (draft: Document | null) => Effect.flatMap(sharedTab(document.id), tab => tab.write(draft)) };
  }).pipe(Effect.provide(sharedLayer));
  // Two first visits from the same browser should not both create a starter.
  return at === null && navigator.locks ? withStorageLock(sharedKey, open) : open;
}
const sharedDocuments = { lastOpened: lastShared, openDocument: openShared,
  createDocument: (text?: string) => createDocument(text).pipe(Effect.provide(sharedLayer)),
  listDocuments: () => listDocuments().pipe(Effect.provide(sharedLayer)) };
const localDocuments = { lastOpened, openDocument: openAt, createDocument: newDocument, listDocuments: documents };

export function BrowserEditor(props: { starterMarkdown: string; provider: string | null; shared?: boolean }) {
  const address = addressIn(usePathname() ?? "");
  return createElement(EditorSurface, {
    ...props, address, here, go, ...(props.shared ? sharedDocuments : localDocuments),
  });
}
