import { Clock, Effect, Option, Schema } from "effect";
import { newestFirst, type DocumentRepository } from "../../../application/ports/document-repository";
import { documentTitle } from "../../../domain/title";
import { DocumentAlreadyExists, DocumentNotFound, RepositoryError, RevisionConflict } from "../../../domain/errors";
import { Document, DocumentId } from "../../../domain/model";

const currentKey = "chiri:current-document";
const documentPrefix = "chiri:document:";
const documentKey = (id: DocumentId) => documentPrefix + id;
const savedAtKey = (id: DocumentId) => `chiri:saved-at:${id}`;
const pendingKey = (id: DocumentId) => `chiri:pending:${id}`;
const decodeRecord = Schema.decodeUnknownOption(Schema.fromJsonString(Document));
// Save times are read apart from the text, so a bad time never makes a document unreadable.
const decodeStamp = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Struct({ savedAt: Schema.Number })));
const decodeTime = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Number));
const savedAtOf = (storage: Storage, id: DocumentId, raw: string) =>
  Option.getOrNull(decodeStamp(raw))?.savedAt ?? Option.getOrNull(decodeTime(storage.getItem(savedAtKey(id))));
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

const write = (storage: Storage, document: Document, savedAt: number | null) => storageIO(() => {
  storage.setItem(documentKey(document.id), JSON.stringify(savedAt === null ? document : { ...document, savedAt }));
  return document;
});
const read = (storage: Storage, id: DocumentId) => Effect.gen(function*() {
  const key = documentKey(id);
  const raw = yield* storageIO(() => storage.getItem(key));
  if (raw === null) return yield* Effect.fail(new DocumentNotFound());
  const decoded = decodeRecord(raw);
  if (Option.isSome(decoded) && decoded.value.id === id) return { document: decoded.value, raw };
  yield* storageIO(() => backup(storage, key, raw));
  return yield* Effect.fail(new BackedUpRecord());
});

export const saveRecord = (storage: Storage, document: Document, expectedRevision: Document["revision"]) => Effect.gen(function*() {
  const current = yield* read(storage, document.id);
  if (current.document.revision !== expectedRevision || document.revision <= expectedRevision) return yield* Effect.fail(new RevisionConflict());
  const savedAt = yield* Clock.currentTimeMillis;
  if (Option.isSome(decodeStamp(current.raw))) return yield* write(storage, document, savedAt);
  // A record from before save times keeps its exact format (e2e/core-flow.spec.ts compares it whole); its time goes beside it,
  // best effort once the text is safe, so a full store never reports a written save as failed.
  yield* write(storage, document, null);
  yield* storageIO(() => storage.setItem(savedAtKey(document.id), JSON.stringify(savedAt))).pipe(Effect.ignore);
  return document;
});

// Every readable record under its own key; backups, misfiled and unreadable records are left as they are.
const list = (storage: Storage) => storageIO(() => Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "").flatMap(key => {
  const raw = key.startsWith(documentPrefix) ? storage.getItem(key) : null;
  const document = raw === null ? null : Option.getOrNull(decodeRecord(raw));
  if (raw === null || document === null || key !== documentKey(document.id)) return [];
  return [{ id: document.id, title: documentTitle(document.markdown), savedAt: savedAtOf(storage, document.id, raw) }];
}).sort(newestFirst));

export function makeLocalStorageRepository(storage: Storage): typeof DocumentRepository.Service {
  return {
    get: id => Effect.map(read(storage, id), ({ document }) => document),
    create: document => withStorageLock(documentKey(document.id), Effect.gen(function*() {
      const raw = yield* storageIO(() => storage.getItem(documentKey(document.id)));
      if (raw !== null) return yield* Effect.fail(new DocumentAlreadyExists());
      return yield* write(storage, document, yield* Clock.currentTimeMillis);
    })),
    save: (document, expectedRevision) => withStorageLock(documentKey(document.id), saveRecord(storage, document, expectedRevision)),
    list: () => list(storage),
  };
}
