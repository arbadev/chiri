"use client";

import { Effect, Layer, Option, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { usePathname } from "next/navigation";
import { createElement } from "react";
import { makeSseTransport } from "../adapters/outbound/collaboration/sse";
import { makeHttpRepository } from "../adapters/outbound/document/http";
import { makeInMemoryRepository } from "../adapters/outbound/document/in-memory";
import { mergeUpdates, openHistory, seedRecord } from "../adapters/inbound/editor/collaboration/seed";
import { EditorSurface } from "../adapters/inbound/editor/editor-surface";
import {
  BackedUpRecord, lastOpened, lastReadable, makeLocalStorageRepository, readableAt, readOnlyHistory, readCurrentId, rememberCurrentId,
  saveRecord, storageIO, strandedDraft, syncStorage, tabCheckpoint, withStorageLock,
} from "../adapters/outbound/document/local-storage";
import { createDocument, listDocuments, openDocument } from "../application/document-library";
import { loadOrCreateDocument, saveMerged, type SyncEntry, type SyncStore } from "../application/documents";
import { DocumentRepository, newestFirst } from "../application/ports/document-repository";
import { DocumentNotFound, RepositoryError } from "../domain/errors";
import { Document, DocumentId, Revision } from "../domain/model";

type Repository = typeof DocumentRepository.Service;
// New documents take their ids from one source, the use cases' SecureRandom; suggestion ids are made apart
// (request-suggestion.ts says why).
const withIds = (repository: Repository) => Layer.merge(Layer.succeed(DocumentRepository, repository), SecureRandom.layerWebCrypto);
const decodeId = Schema.decodeUnknownOption(DocumentId);

// Once this page holds the only copy of a writer's words, the warning outlives every editor view, without retaining one.
function warnForMemory(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = true; }
const protectMemory = () => window.addEventListener("beforeunload", warnForMemory);

// Without `at`: the document this browser had open last, or a new one from the starter. With `at`: that document, which
// becomes the one this browser had open last; it is never created, so a missing record is DocumentNotFound.
export function openCurrentDocument(starter: string, getStorage = () => window.localStorage, getTab = () => window.sessionStorage, at?: DocumentId, seed?: typeof seedRecord) {
  return Effect.gen(function*() {
    const storage = yield* storageIO(getStorage);
    const repository = withIds(makeLocalStorageRepository(storage, seed));
    return yield* withStorageLock("chiri:current-document", Effect.gen(function*() {
      const current = yield* readCurrentId(storage), scratch = yield* storageIO(getTab);
      const id = at ?? current.id;
      const prior = id && tabCheckpoint(scratch, id);
      const pending = prior ? yield* prior.read : { draft: null, recovered: false };
      const { draft, recovered } = pending;
      const draftRecord = "sync" in pending && typeof pending.sync === "string" ? pending.sync : null;
      if (id && seed && (yield* storageIO(() => storage.getItem(`chiri:document:${id}`) === null))) {
        const restored = yield* syncStorage(storage, id).restoreCheckpoint(draft, draftRecord, seed, openHistory);
        if (!restored && recovered) return yield* Effect.fail(new RepositoryError());
      }
      const fallback = draft?.markdown ?? starter;
      const loaded = yield* Effect.gen(function*() {
        const document = at ? yield* openDocument(at) : yield* loadOrCreateDocument(id, fallback);
        return { document, recovered: (!at && current.recovered) || recovered, previousDraft: pending.previousDraft ?? null };
      }).pipe(
        Effect.catchIf(error => error instanceof BackedUpRecord, error => Effect.gen(function*() {
          // A readable checkpoint proves ownership even if the primary envelope (not just its sync field) is damaged.
          if (id && seed && (yield* syncStorage(storage, id).restoreCheckpoint(draft, draftRecord, seed, openHistory))) {
            return { document: yield* openDocument(id), recovered: true, previousDraft: error.previousDraft };
          }
          if (!at || draft !== null || current.id === at) return { document: yield* createDocument(fallback), recovered: true, previousDraft: error.previousDraft };
          return yield* Effect.fail(error);
        })),
        Effect.provide(repository),
      );
      if (current.id !== loaded.document.id) yield* rememberCurrentId(storage, loaded.document.id);
      const rotated = id !== loaded.document.id;
      const store = syncStorage(storage, loaded.document.id), entry = seed && (yield* store.prepare(seed, openHistory, rotated ? null : draftRecord));
      if (prior && (recovered || (rotated && draft))) yield* prior.write(null);
      return { ...loaded, ...(entry && { document: entry.document, recovered: loaded.recovered || entry.recovered,
        previousDraft: loaded.previousDraft ?? entry.previousDraft ?? null, sync: { store, record: entry.sync, missing: false,
        draftRecord: rotated ? null : draftRecord } }),
        draft: rotated ? null : draft, checkpoint: tabCheckpoint(scratch, loaded.document.id).write,
        saveOnLeave: saveRecord.bind(null, storage), repository, unavailable: false };
    })).pipe(Effect.catchTag("RepositoryError", error => Effect.gen(function*() {
      if (seed) return yield* Effect.fail(error); // The syncing opener recovers histories, not a text-only view.
      const readable = yield* (at ? readableAt(at, () => storage, getTab) : lastReadable(storage, getTab));
      return { ...readable, recovered: false, unavailable: true, repository, checkpoint: () => Effect.fail(error) };
    })));
  });
}

// Where a page keeps its documents, chosen once: this browser's storage, or one memory the editor and the library share.
// root: the starter only that memory holds, which the root reopens for as long as the page lives.
type Page = { readonly memory: Repository; readonly unavailable: boolean; root?: DocumentId; histories?: Map<DocumentId, string> };

// The page can still join and edit when persistent storage is denied, but cannot promise a durable backup.
function memoryHistory(page: Page, id: DocumentId): SyncStore {
  const records = page.histories ??= new Map();
  return {
    backup: () => Effect.fail(new RepositoryError()),
    adopt: (history, local, current) => Effect.gen(function*() {
      if (local || !current()) return yield* Effect.fail(new RepositoryError());
      const { markdown, sync } = history.snapshot();
      const document = yield* page.memory.create({ id, markdown, revision: Revision.make(0) }).pipe(Effect.mapError(() => new RepositoryError()));
      records.set(id, sync);
      return document;
    }),
    save: (base, history, current) => saveMerged(base, history,
      page.memory.get(id).pipe(Effect.map(document => ({ document, sync: records.get(id) ?? null })), Effect.mapError(() => new RepositoryError())),
      (next, sync, prior) => Effect.gen(function*() {
        if (next !== prior.document) yield* page.memory.save(next, prior.document.revision).pipe(Effect.mapError(() => new RepositoryError()));
        records.set(id, sync);
      }), current),
  };
}

// The returned address is where the document opens from now on; null keeps the root's, for a document only this page
// holds, which no address would find after a reload.
export function openSessionDocument(starter: string, getStorage = () => window.localStorage, getTab = () => window.sessionStorage,
  page: Page = { memory: makeInMemoryRepository(), unavailable: false }, at?: DocumentId, seed?: typeof seedRecord) {
  return Effect.gen(function*() {
    const memory = withIds(page.memory);
    const inMemory = (document: Document, draft: Document | null, address: DocumentId | null, recovered?: string) => {
      const value = { document, draft, address, repository: memory, unavailable: true, recovered: false, protectMemory, checkpoint: () => Effect.void };
      if (!seed) return value;
      const id = document.id, store = memoryHistory(page, id), records = page.histories!;
      const record = records.get(id) ?? recovered ?? seed(document.markdown); // Only a new page-owned document needs seeding here.
      records.set(id, record);
      return { ...value, sync: { store, record, draftRecord: draft ? record : null, missing: false } };
    };
    // A document this page keeps in memory opens as this page left it.
    const kept = at ? yield* Effect.option(openDocument(at).pipe(Effect.provide(memory))) : Option.none<Document>();
    if (Option.isSome(kept)) return inMemory(kept.value, null, kept.value.id);
    const stored = page.unavailable ? null
      : yield* openCurrentDocument(starter, getStorage, getTab, at, seed).pipe(Effect.catchTag("RepositoryError", () => Effect.succeed(null)));
    if (stored && !stored.unavailable) return { ...stored, address: stored.document.id };
    // Keep any readable draft, but never write through a denied lock or overwrite a damaged record.
    if (seed) {
      const id = at ?? Option.getOrNull(decodeId(lastOpened(getStorage))) ?? (yield* strandedDraft(getStorage, getTab))?.id;
      if (id) {
        const held = yield* Effect.option(page.memory.get(id));
        if (Option.isSome(held)) return inMemory(held.value, null, id);
        const readable = yield* readOnlyHistory(id, getStorage, getTab, openHistory);
        if (readable) return inMemory(yield* page.memory.create(readable.document), readable.draft, id, readable.record);
        if (at) return yield* Effect.fail(new DocumentNotFound());
      }
    } else {
      const readable = !page.unavailable ? stored : yield* (at ? readableAt(at, getStorage, getTab)
        : Effect.flatMap(storageIO(getStorage), storage => lastReadable(storage, getTab))).pipe(Effect.orElseSucceed(() => null));
      const draft = readable ? readable.draft : at ? null : yield* strandedDraft(getStorage, getTab);
      const source = readable?.document ?? draft;
      if (at && !source) return yield* Effect.fail((yield* Effect.isSuccess(storageIO(getStorage))) ? new DocumentNotFound() : new RepositoryError());
      if (source) {
        const held = yield* Effect.option(page.memory.get(source.id));
        return Option.isSome(held) ? inMemory(held.value, null, source.id) : inMemory(yield* page.memory.create(source), draft, source.id);
      }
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
export function openDocumentLibrary(getStorage = () => window.localStorage, memory = makeInMemoryRepository(), seed?: typeof seedRecord) {
  return withStorageLock("chiri:documents", Effect.gen(function*() {
    const storage = yield* storageIO(getStorage), repository = makeLocalStorageRepository(storage, seed);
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
    page = Effect.runPromise(openDocumentLibrary(undefined, memory, seedRecord).pipe(Effect.map(library => ({ ...library, memory }))));
  }
  return page;
}

const openAt = (starter: string, at: string | null) => Effect.flatMap(Effect.promise(thisPage), page => {
  if (at === null) return openSessionDocument(starter, undefined, undefined, page, undefined, seedRecord);
  const id = Option.getOrNull(decodeId(at));
  if (!id) return Effect.fail(new DocumentNotFound());
  return openSessionDocument(starter, undefined, undefined, page, id, seedRecord).pipe(Effect.catchTag("DocumentNotFound", () => Effect.gen(function*() {
    const storage = yield* storageIO(() => window.localStorage);
    // A room may wait only after the primary, tab and exit journal all answered 'absent'.
    if (yield* readOnlyHistory(id, () => storage, () => window.sessionStorage, openHistory)) {
      return yield* Effect.fail(new RepositoryError());
    }
    const store = page.unavailable ? memoryHistory(page, id) : syncStorage(storage, id);
    return { document: { id, revision: Revision.make(0), markdown: "" }, address: id, unavailable: page.unavailable, ...(page.unavailable && { protectMemory }),
      repository: page.layer, draft: null, recovered: false, checkpoint: (draft: Document | null, sync?: string) =>
        page.unavailable ? Effect.void : storageIO(() => window.sessionStorage).pipe(Effect.flatMap(tab => tabCheckpoint(tab, id).write(draft, sync))),
      sync: { store, record: null, draftRecord: null, missing: true } };
  })));
});
// A full store refuses a new document; the page then keeps it in memory, as it does any document it cannot store.
const newDocument = (markdown?: string) => Effect.flatMap(Effect.promise(thisPage), page => {
  const inMemory = createDocument(markdown).pipe(Effect.provide(withIds(page.memory)), Effect.tap(() => Effect.sync(() => { if (markdown) protectMemory(); })));
  return page.unavailable ? inMemory : createDocument(markdown).pipe(Effect.provide(page.layer), Effect.catch(() => inMemory));
});
// Open prefers the page's copy over a stored one at the same address; the list must show that same copy.
const documents = () => Effect.flatMap(Effect.promise(thisPage), page => Effect.gen(function*() {
  const held = yield* page.memory.list();
  const unsaved = held.map(row => ({ ...row, unsaved: true }));
  if (page.unavailable) return unsaved;
  const readStored = listDocuments().pipe(Effect.provide(page.layer));
  if (!held.length) return yield* readStored;
  const stored = yield* Effect.option(readStored);
  if (Option.isNone(stored)) return Object.assign(unsaved, { unreadable: true });
  const ids = new Set(held.map(row => row.id));
  return [...unsaved, ...stored.value.filter(row => !ids.has(row.id))].sort(newestFirst);
}));
// The native History API: switching documents renders no route, so the editor decides when a document has been left.
const go = (to: string | null, replace: boolean) => window.history[replace ? "replaceState" : "pushState"](null, "", to === null ? "/" : `/d/${to}`);
// `/d/<documentId>` is a document's address; `/` opens the one this browser had open last.
const addressIn = (pathname: string) => /^\/d\/([^/]+)$/.exec(pathname)?.[1] ?? null;
const here = () => addressIn(window.location.pathname);

const sharedKey = "chiri:shared-current";
const lastShared = () => lastOpened(undefined, sharedKey);
const sharedPending = "chiri:shared-pending:";
const sharedTab = (id: DocumentId) => storageIO(() => tabCheckpoint(window.sessionStorage, id, sharedPending));
// What this browser could not merge stays in this browser, beside its shared keys; the same text is never kept twice.
const keepShared = (id: DocumentId, kept?: { markdown: string; sync?: string }) => kept === undefined ? Effect.void : storageIO(() => {
  const storage = window.localStorage, prefix = `chiri:shared-backup:${id}:`, raw = JSON.stringify({ id, ...kept });
  for (let i = 0; i < storage.length; i++) if (storage.key(i)?.startsWith(prefix) && storage.getItem(storage.key(i)!) === raw) return;
  storage.setItem(prefix + Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(36)).join(""), raw);
});
// Refuse a readable history paired with someone else's words before *any* shared reader can save over them.
class UnpairedText extends RepositoryError { constructor(readonly copyable: string) { super(); } }
const keptMismatch = (id: DocumentId, markdown: string, sync: string) => Effect.gen(function*() {
  let history: ReturnType<typeof openHistory> | undefined;
  try { history = openHistory(sync); } catch { /* Back up before the existing unreadable-history recovery. */ }
  try { if (history?.matchesMarkdown(markdown)) return false; } finally { history?.destroy(); }
  yield* keepShared(id, { markdown, sync }).pipe(Effect.mapError(() => new UnpairedText(markdown)));
  return history !== undefined;
});
const http = makeHttpRepository();
const sharedRepository = { ...http, getEntry: (id: DocumentId) => Effect.gen(function*() {
  const entry = yield* http.getEntry(id), { markdown } = entry.document;
  if (entry.sync && (yield* keptMismatch(id, markdown, entry.sync))) return yield* Effect.fail(new UnpairedText(markdown));
  return entry;
}) };
const sharedLayer = withIds(sharedRepository);
// The server keeps each history beside its text. Past a document's first history every write advances the revision,
// so the save check alone tells this browser whether another one wrote since it read.
function sharedHistory(id: DocumentId): SyncStore {
  const read = sharedRepository.getEntry(id).pipe(Effect.mapError(() => new RepositoryError()));
  const write = (next: Document, sync: string, prior: SyncEntry) => sharedRepository.saveEntry(
    next.revision > prior.document.revision ? next : { ...next, revision: Revision.make(prior.document.revision + 1) }, sync, prior.document.revision,
  ).pipe(Effect.catchTag("DocumentNotFound", () => Effect.fail(new RepositoryError())));
  return {
    backup: kept => keepShared(id, kept),
    // Adopt the relay's copy: merge the stored history when it is the same one, otherwise keep it here before replacing it.
    adopt: (history, local, current) => Effect.gen(function*() {
      if (local) yield* keepShared(id, local());
      for (let attempt = 0; ; attempt++) {
        const prior = yield* read;
        if (!current()) return yield* Effect.fail(new RepositoryError());
        if (prior.sync !== null && !history.mergeRecord(prior.sync)) yield* keepShared(id, { markdown: prior.document.markdown, sync: prior.sync });
        const { markdown, sync } = history.snapshot();
        const written = yield* Effect.result(write({ ...prior.document, markdown }, sync, prior));
        if (written._tag === "Success") return written.success;
        if (written.failure._tag !== "RevisionConflict" || attempt === 2) return yield* Effect.fail(new RepositoryError());
      }
    }),
    // A closing page cannot wait for the server: the tab keeps its draft with its history, and the page warns.
    save: (base, history, current, exit) => exit ? Effect.fail(new RepositoryError()) : Effect.suspend(() => {
      let written: Document | undefined;
      return saveMerged(base, history, read, (next, sync, prior) => Effect.map(write(next, sync, prior), document => { written = document; }), current)
        .pipe(Effect.map(next => written ?? next));
    }),
  };
}
// A text-only entry gets its first history here, once: only one browser's can fill it at that revision, and every
// other browser opens the stored one. The stored Markdown, revision and save time stay as they are.
const sharedEntry = (id: DocumentId) => Effect.gen(function*() {
  for (let attempt = 0; attempt < 3; attempt++) {
    const entry = yield* sharedRepository.getEntry(id);
    if (entry.sync !== null) return { document: entry.document, sync: entry.sync };
    const sync = seedRecord(entry.document.markdown);
    const seeded = yield* Effect.result(sharedRepository.saveEntry(entry.document, sync, entry.document.revision));
    if (seeded._tag === "Success") return { document: entry.document, sync };
    if (seeded.failure._tag !== "RevisionConflict") return yield* Effect.fail(seeded.failure);
  }
  return yield* Effect.fail(new RepositoryError());
});
function openShared(starter: string, at: string | null, current: () => boolean) {
  const open = Effect.gen(function*() {
    const id = Option.getOrNull(decodeId((at ?? lastShared())?.toLowerCase()));
    if (at !== null && !id) return yield* Effect.fail(new DocumentNotFound());
    const empty = { draft: null, recovered: false, previousDraft: null };
    const pending = id ? yield* sharedTab(id).pipe(Effect.flatMap(tab => tab.read), Effect.catch(() => Effect.gen(function*() {
      // A refused backup may be the only thing that failed. Never open over a readable checkpoint in that case.
      const raw = yield* storageIO(() => window.sessionStorage.getItem(sharedPending + id)).pipe(Effect.orElseSucceed(() => null));
      if (raw === null) return empty;
      const draft = Option.getOrNull(Schema.decodeUnknownOption(Schema.fromJsonString(Document))(raw));
      return yield* Effect.fail({ _tag: "RepositoryError", draft: draft?.id === id ? draft.markdown : null });
    }))) : empty;
    const { draft, recovered } = pending, draftRecord = "sync" in pending && typeof pending.sync === "string" ? pending.sync : null;
    const unreadable = (error: { readonly _tag: string }) => ({ _tag: error._tag, draft: draft?.markdown ?? (error instanceof UnpairedText ? error.copyable : null) });
    if (draft && draftRecord !== null && (yield* keptMismatch(draft.id, draft.markdown, draftRecord).pipe(Effect.mapError(unreadable)))) {
      // The exact raw pair is safely backed up. Offer its words now; the next open can use the undamaged server copy.
      if (current()) yield* sharedTab(draft.id).pipe(Effect.flatMap(tab => tab.write(null)), Effect.mapError(unreadable));
      return yield* Effect.fail({ _tag: "RepositoryError", draft: draft.markdown });
    }
    // With a pending draft even the root must not replace a missing document with a starter.
    const opened = id && (at !== null || draft) ? yield* openDocument(id).pipe(Effect.mapError(unreadable)) : yield* loadOrCreateDocument(id, starter);
    const { document, sync: record } = yield* sharedEntry(opened.id).pipe(Effect.mapError(unreadable));
    // The next address may already have opened while this response was on the wire.
    if (current()) {
      if (document.id === id && "clearRecovered" in pending && pending.clearRecovered) yield* pending.clearRecovered.pipe(Effect.ignore);
      yield* storageIO(() => window.localStorage).pipe(Effect.flatMap(storage => rememberCurrentId(storage, document.id, sharedKey)), Effect.ignore);
    }
    return { document, draft, recovered, previousDraft: document.id === id ? pending.previousDraft ?? null : null, repository: sharedLayer, unavailable: false, address: document.id,
      checkpoint: (draft: Document | null, sync?: string) => Effect.flatMap(sharedTab(document.id), tab => tab.write(draft, sync)),
      sync: { store: sharedHistory(document.id), record, draftRecord, missing: false } };
  }).pipe(Effect.provide(sharedLayer));
  // Two first visits from the same browser should not both create a starter.
  return at === null && navigator.locks ? withStorageLock(sharedKey, open) : open;
}
// Both storage modes reach the other writers through the same relay.
const transport = makeSseTransport(mergeUpdates);
const sharedDocuments = { lastOpened: lastShared, openDocument: openShared,
  createDocument: (text?: string) => createDocument(text).pipe(Effect.provide(sharedLayer)),
  listDocuments: () => listDocuments().pipe(Effect.provide(sharedLayer)), transport };
const localDocuments = { lastOpened, openDocument: openAt, createDocument: newDocument, listDocuments: documents, transport };

export function BrowserEditor(props: { starterMarkdown: string; provider: string | null; shared?: boolean }) {
  const address = addressIn(usePathname() ?? "");
  return createElement(EditorSurface, {
    ...props, address, here, go, ...(props.shared ? sharedDocuments : localDocuments),
  });
}
