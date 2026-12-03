import { Clock, Effect, Option, Schema } from "effect";
import { newestFirst, type DocumentRepository } from "../../../application/ports/document-repository";
import { documentOpening, documentTitle } from "../../../domain/title";
import { DocumentAlreadyExists, DocumentNotFound, RepositoryError, RevisionConflict } from "../../../domain/errors";
import { Document, DocumentId } from "../../../domain/model";

const currentKey = "chiri:current-document";
const documentPrefix = "chiri:document:";
const documentKey = (id: DocumentId) => documentPrefix + id;
const pendingPrefix = "chiri:pending:";
const pendingKey = (id: DocumentId) => pendingPrefix + id;
const decodeRecord = Schema.decodeUnknownOption(Schema.fromJsonString(Document));
// The save time is read apart from the text, so a bad one never makes a document unreadable. Records main wrote have none.
const decodeSavedAt = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Struct({ savedAt: Schema.Number })));
const decodeId = Schema.decodeUnknownOption(DocumentId);
export class BackedUpRecord extends RepositoryError {}

export function storageIO<A>(operation: () => A) {
  return Effect.try({ try: operation, catch: () => new RepositoryError() });
}

// localStorage operations are atomic individually, not across a read/compare/write sequence.
// The locked effect runs with the caller's services, such as its Clock.
export function withStorageLock<A, E>(key: string, effect: Effect.Effect<A, E>) {
  return Effect.flatMap(Effect.context(), context => Effect.tryPromise({
    try: () => navigator.locks.request(key, () => Effect.runPromiseWith(context)(Effect.result(effect))),
    catch: () => new RepositoryError(),
  })).pipe(Effect.flatMap(Effect.fromResult));
}

// Reading the same damaged value again must not fill storage with copies of it.
function backup(storage: Storage, key: string, raw: string) {
  const copies = Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "").filter(name => name.startsWith(`${key}:backup:`));
  if (!copies.some(name => storage.getItem(name) === raw)) storage.setItem(`${key}:backup:${crypto.randomUUID()}`, raw);
}

export function readCurrentId(storage: Storage) {
  return storageIO(() => {
    const raw = storage.getItem(currentKey);
    if (raw === null) return { id: null, recovered: false };
    const id = decodeId(raw);
    if (Option.isSome(id)) return { id: id.value, recovered: false };
    backup(storage, currentKey, raw);
    return { id: null, recovered: true };
  });
}

export const rememberCurrentId = (storage: Storage, id: DocumentId, key = currentKey) => storageIO(() => storage.setItem(key, id));

// A denied lock or checkpoint must not hide the persisted text behind the starter, or write without a lock.
export const lastReadable = (storage: Storage, getTab: () => Storage) => storageIO(() => {
  const id = Option.getOrThrow(decodeId(storage.getItem(currentKey)));
  let draft: Document | null = null;
  try {
    const tab = decodeRecord(getTab().getItem(pendingKey(id)));
    if (Option.isSome(tab) && tab.value.id === id) draft = tab.value;
  } catch { /* Session storage itself may be denied. */ }
  try {
    const doc = decodeRecord(storage.getItem(documentKey(id)));
    if (Option.isSome(doc) && doc.value.id === id && (!draft || draft.markdown === doc.value.markdown)) return { document: doc.value, draft: null };
  } catch { /* The tab checkpoint may be the only readable copy. */ }
  if (draft) return { document: draft, draft };
  throw new RepositoryError();
});

// lastReadable for an address: the committed record, or this tab's draft of it when that differs. Nothing is written.
export function readableAt(id: DocumentId, getStorage: () => Storage, getTab: () => Storage) {
  return storageIO(() => {
    const read = (get: () => Storage, key: string) => {
      try {
        const document = Option.getOrNull(decodeRecord(get().getItem(key)));
        return document?.id === id ? document : null;
      } catch { return null; }
    };
    const stored = read(getStorage, documentKey(id)), draft = read(getTab, pendingKey(id));
    if (stored && (!draft || draft.markdown === stored.markdown)) return { document: stored, draft: null };
    if (draft) return { document: draft, draft };
    throw new Error("Nothing of this document can be read.");
  });
}

// With no readable pointer, only this tab's single, valid checkpoint has an unambiguous owner.
export function strandedDraft(getStorage: () => Storage, getTab: () => Storage) {
  return storageIO(() => {
    try { getStorage().getItem(currentKey); return null; } catch { /* The pointer is blocked. */ }
    const tab = getTab();
    const keys = Array.from({ length: tab.length }, (_, i) => tab.key(i))
      .filter(key => key?.startsWith(pendingPrefix) && key.split(":").length === 3);
    if (keys.length !== 1) return null;
    const key = keys[0]!;
    const draft = Option.getOrNull(decodeRecord(tab.getItem(key)));
    return draft && key === pendingKey(draft.id) ? draft : null;
  }).pipe(Effect.orElseSucceed(() => null));
}

// The id of the document this browser had open last, as stored; null when there is none or storage is blocked.
export function lastOpened(getStorage = () => window.localStorage, key = currentKey) {
  try { return getStorage().getItem(key); } catch { return null; }
}

// Page teardown may interrupt a Web Lock request. Keep the uncommitted bytes in this tab until saved.
export function tabCheckpoint(storage: Storage, id: DocumentId, prefix = pendingPrefix) {
  const key = prefix + id;
  return {
    read: storageIO(() => {
      const raw = storage.getItem(key);
      if (raw === null) return { draft: null, recovered: false };
      const decoded = decodeRecord(raw);
      if (Option.isSome(decoded) && decoded.value.id === id) return { draft: decoded.value, recovered: false };
      backup(storage, key, raw);
      storage.removeItem(key);
      return { draft: null, recovered: true };
    }),
    write: (draft: Document | null) => storageIO(() => {
      if (draft === null) storage.removeItem(key);
      else storage.setItem(key, JSON.stringify(draft));
    }),
  };
}

const write = (storage: Storage, document: Document, savedAt: number) => storageIO(() => {
  storage.setItem(documentKey(document.id), JSON.stringify({ ...document, savedAt }));
  return document;
});
const get = (storage: Storage, id: DocumentId) => Effect.gen(function*() {
  const key = documentKey(id);
  const raw = yield* storageIO(() => storage.getItem(key));
  if (raw === null) return yield* Effect.fail(new DocumentNotFound());
  const decoded = decodeRecord(raw);
  if (Option.isSome(decoded) && decoded.value.id === id) return decoded.value;
  yield* storageIO(() => backup(storage, key, raw));
  return yield* Effect.fail(new BackedUpRecord());
});

export const saveRecord = (storage: Storage, document: Document, expectedRevision: Document["revision"]) => Effect.gen(function*() {
  const current = yield* get(storage, document.id);
  if (current.revision !== expectedRevision || document.revision <= expectedRevision) return yield* Effect.fail(new RevisionConflict());
  return yield* write(storage, document, yield* Clock.currentTimeMillis);
});

// Every readable record under its own key; backups, misfiled and unreadable records are left as they are.
const list = (storage: Storage) => storageIO(() => Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "").flatMap(key => {
  const raw = key.startsWith(documentPrefix) ? storage.getItem(key) : null;
  const document = raw === null ? null : Option.getOrNull(decodeRecord(raw));
  if (raw === null || document === null || key !== documentKey(document.id)) return [];
  const { id, markdown } = document;
  return [{ id, title: documentTitle(markdown), opening: documentOpening(markdown), savedAt: Option.getOrNull(decodeSavedAt(raw))?.savedAt ?? null }];
}).sort(newestFirst));

export function makeLocalStorageRepository(storage: Storage): typeof DocumentRepository.Service {
  return {
    get: id => get(storage, id),
    create: document => withStorageLock(documentKey(document.id), Effect.gen(function*() {
      const raw = yield* storageIO(() => storage.getItem(documentKey(document.id)));
      if (raw !== null) return yield* Effect.fail(new DocumentAlreadyExists());
      return yield* write(storage, document, yield* Clock.currentTimeMillis);
    })),
    save: (document, expectedRevision, beforeWrite = Effect.void) => withStorageLock(documentKey(document.id),
      Effect.andThen(beforeWrite, saveRecord(storage, document, expectedRevision))),
    list: () => list(storage),
  };
}
