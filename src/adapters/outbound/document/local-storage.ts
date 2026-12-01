import { Effect, Option, Schema } from "effect";
import type { DocumentRepository } from "../../../application/ports/document-repository";
import { DocumentAlreadyExists, DocumentNotFound, RepositoryError, RevisionConflict } from "../../../domain/errors";
import { Document, DocumentId } from "../../../domain/model";

const currentKey = "chiri:current-document";
const documentKey = (id: DocumentId) => `chiri:document:${id}`;
const decodeRecord = Schema.decodeUnknownOption(Schema.fromJsonString(Document));
const decodeId = Schema.decodeUnknownOption(DocumentId);
export class BackedUpRecord extends RepositoryError {}

export function storageIO<A>(operation: () => A) {
  return Effect.try({ try: operation, catch: () => new RepositoryError() });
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

export function makeLocalStorageRepository(storage: Storage): typeof DocumentRepository.Service {
  const write = (document: Document) => storageIO(() => {
    storage.setItem(documentKey(document.id), JSON.stringify(document));
    return document;
  });
  const get = (id: DocumentId) => Effect.gen(function*() {
    const key = documentKey(id);
    const raw = yield* storageIO(() => storage.getItem(key));
    if (raw === null) return yield* Effect.fail(new DocumentNotFound());
    const decoded = decodeRecord(raw);
    if (Option.isSome(decoded) && decoded.value.id === id) return decoded.value;
    yield* storageIO(() => backup(storage, key, raw));
    return yield* Effect.fail(new BackedUpRecord());
  });
  return {
    get,
    create: document => Effect.gen(function*() {
      const raw = yield* storageIO(() => storage.getItem(documentKey(document.id)));
      if (raw !== null) return yield* Effect.fail(new DocumentAlreadyExists());
      return yield* write(document);
    }),
    save: (document, expectedRevision) => Effect.gen(function*() {
      const current = yield* get(document.id);
      if (current.revision !== expectedRevision || document.revision <= expectedRevision) {
        return yield* Effect.fail(new RevisionConflict());
      }
      return yield* write(document);
    }),
  };
}
