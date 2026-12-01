import { Effect, Option, Schema } from "effect";
import type { DocumentRepository } from "../../../application/ports/document-repository";
import { DocumentAlreadyExists, DocumentNotFound, RepositoryError, RevisionConflict } from "../../../domain/errors";
import { Document, DocumentId } from "../../../domain/model";

const currentKey = "chiri:current-document";
const documentKey = (id: DocumentId) => `chiri:document:${id}`;
const pendingKey = (id: DocumentId) => `chiri:pending:${id}`;
const decodeRecord = Schema.decodeUnknownOption(Schema.fromJsonString(Document));
const decodeId = Schema.decodeUnknownOption(DocumentId);
export class BackedUpRecord extends RepositoryError {}

export function storageIO<A>(operation: () => A) {
  return Effect.try({ try: operation, catch: () => new RepositoryError() });
}

// localStorage operations are atomic individually, not across a read/compare/write sequence.
export function withStorageLock<A, E>(key: string, effect: Effect.Effect<A, E>) {
  return Effect.tryPromise({
    try: () => navigator.locks.request(key, () => Effect.runPromise(Effect.result(effect))),
    catch: () => new RepositoryError(),
  }).pipe(Effect.flatMap(Effect.fromResult));
}

function backup(storage: Storage, key: string, raw: string) {
  storage.setItem(`${key}:backup:${crypto.randomUUID()}`, raw);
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

export const rememberCurrentId = (storage: Storage, id: DocumentId) => storageIO(() => storage.setItem(currentKey, id));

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

// Page teardown may interrupt a Web Lock request. Keep the uncommitted bytes in this tab until saved.
export function tabCheckpoint(storage: Storage, id: DocumentId) {
  const key = pendingKey(id);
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

const write = (storage: Storage, document: Document) => storageIO(() => {
  storage.setItem(documentKey(document.id), JSON.stringify(document));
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
  return yield* write(storage, document);
});

export function makeLocalStorageRepository(storage: Storage): typeof DocumentRepository.Service {
  return {
    get: id => get(storage, id),
    create: document => withStorageLock(documentKey(document.id), Effect.gen(function*() {
      const raw = yield* storageIO(() => storage.getItem(documentKey(document.id)));
      if (raw !== null) return yield* Effect.fail(new DocumentAlreadyExists());
      return yield* write(storage, document);
    })),
    save: (document, expectedRevision) => withStorageLock(documentKey(document.id), saveRecord(storage, document, expectedRevision)),
  };
}
