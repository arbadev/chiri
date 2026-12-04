import { Clock, Effect, Option, Schema } from "effect";
import { saveMerged, type SyncEntry, type SyncHistory, type SyncSnapshot } from "../../../application/documents";
import { newestFirst, type DocumentRepository } from "../../../application/ports/document-repository";
import { editDocument } from "../../../domain/document";
import { documentOpening, documentTitle } from "../../../domain/title";
import { DocumentAlreadyExists, DocumentNotFound, RepositoryError, RevisionConflict } from "../../../domain/errors";
import { Document, DocumentId, Revision } from "../../../domain/model";

const currentKey = "chiri:current-document";
const documentPrefix = "chiri:document:";
const documentKey = (id: DocumentId) => documentPrefix + id;
const pendingPrefix = "chiri:pending:";
const pendingKey = (id: DocumentId) => pendingPrefix + id;
const decodeRecord = Schema.decodeUnknownOption(Schema.fromJsonString(Document));
// The save time is read apart from the text, so a bad one never makes a document unreadable. Records main wrote have none.
const decodeSavedAt = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Struct({ savedAt: Schema.Number })));
const decodeId = Schema.decodeUnknownOption(DocumentId);
export class BackedUpRecord extends RepositoryError {
  constructor(readonly previousDraft: string | null) { super(); }
}

// An unreadable envelope may still contain the writer's Markdown. Never offer another document's text as theirs.
function backedUpText(raw: string, id: DocumentId, requireOwner = false): string | null {
  try {
    const record = JSON.parse(raw);
    if ((requireOwner || record?.id !== undefined) && record?.id !== id) return null;
    if (typeof record?.markdown === "string") return record.markdown;
  } catch { /* The raw text is all that could be kept. */ }
  return requireOwner ? null : raw;
}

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

type OpenHistory = (record: string) => SyncHistory & { destroy(): void };
function exitNames(storage: Storage, key: string) {
  // Some stores expose named entries but deny their indexed key reader.
  let names: string[];
  try { names = Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? ""); }
  catch (error) {
    names = Object.keys(storage).filter(name => storage.getItem(name) !== null);
    if (names.length !== storage.length) throw error;
  }
  return names.filter(name => name.startsWith(`${key}:exit:`));
}

// No lock or refused fold: read each text together with its own history. Never seed, clear or back up in this path.
export function readOnlyHistory(id: DocumentId, getStorage: () => Storage, getTab: () => Storage, open: OpenHistory) {
  const key = documentKey(id), refusal = (draft: string | null) => Object.assign(new RepositoryError(), { draft });
  return Effect.try({ try: () => {
    let uncertain = false, previousDraft: string | null = null;
    const entry = (get: () => Storage, name: string) => {
      try {
        const raw = get().getItem(name); if (raw === null) return null;
        const document = Option.getOrNull(decodeRecord(raw));
        if (document?.id !== id) {
          if (name === key || name === pendingKey(id)) previousDraft = backedUpText(raw, id, true) ?? previousDraft;
          throw new RepositoryError();
        }
        const sync: unknown = JSON.parse(raw).sync;
        return { document, sync: sync === undefined ? null : typeof sync === "string" ? sync : "" };
      } catch { uncertain = true; return null; }
    };
    const primary = entry(getStorage, key), tab = entry(getTab, pendingKey(id));
    let names: string[] = [];
    try { names = exitNames(getStorage(), key); } catch { uncertain = true; }
    const exits = names.map(name => entry(getStorage, name));
    const source = primary ?? tab ?? exits.find(e => e !== null);
    if (!source) { if (uncertain) throw Object.assign(refusal(null), { previousDraft }); return null; }
    let history: ReturnType<OpenHistory> | null = null;
    try {
      for (const e of [primary, tab, ...exits]) {
        if (!e || e.sync === null) continue;
        if (history && history.mergeRecord(e.sync)) continue;
        let other: ReturnType<OpenHistory>;
        try { other = open(e.sync); } catch { throw refusal(e.document.markdown); }
        if (!history) { history = other; continue; }
        try { throw refusal(other.snapshot().markdown); } finally { other.destroy(); }
      }
      if (!history) throw refusal((tab ?? source).document.markdown);
      const { markdown, sync } = history.snapshot();
      for (const draft of [tab, ...exits]) {
        if (draft?.sync === null && draft.document.markdown !== markdown && draft.document.markdown !== primary?.document.markdown) throw refusal(draft.document.markdown);
      }
      return { document: { ...source.document, markdown }, draft: tab && sync !== primary?.sync ? tab.document : null, record: sync };
    } finally { history?.destroy(); }
  }, catch: error => error instanceof RepositoryError ? error : new RepositoryError() });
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
      if (Option.isSome(decoded) && decoded.value.id === id) {
        const sync: unknown = JSON.parse(raw).sync;
        if (sync !== undefined && typeof sync !== "string") backup(storage, key, raw);
        return { draft: decoded.value, recovered: false, ...(typeof sync === "string" && { sync }) };
      }
      backup(storage, key, raw);
      // A missing server row or failed open must not consume the only chance to offer the owner's words.
      return { draft: null, recovered: true, previousDraft: backedUpText(raw, id, prefix !== pendingPrefix),
        clearRecovered: storageIO(() => { if (storage.getItem(key) === raw) storage.removeItem(key); }) };
    }),
    write: (draft: Document | null, sync?: string) => storageIO(() => {
      if (draft === null) storage.removeItem(key);
      else storage.setItem(key, JSON.stringify({ ...draft, ...(sync !== undefined && { sync }) }));
    }),
  };
}

const write = (storage: Storage, document: Document, savedAt: number, sync?: string) => storageIO(() => {
  storage.setItem(documentKey(document.id), JSON.stringify({ ...document, savedAt, ...(sync !== undefined && { sync }) }));
  return document;
});
const get = (storage: Storage, id: DocumentId) => Effect.gen(function*() {
  const key = documentKey(id);
  const raw = yield* storageIO(() => storage.getItem(key));
  if (raw === null) return yield* Effect.fail(new DocumentNotFound());
  const decoded = decodeRecord(raw);
  if (Option.isSome(decoded) && decoded.value.id === id) return decoded.value;
  yield* storageIO(() => backup(storage, key, raw));
  return yield* Effect.fail(new BackedUpRecord(backedUpText(raw, id)));
});

export const saveRecord = (storage: Storage, document: Document, expectedRevision: Document["revision"]) => Effect.gen(function*() {
  const current = yield* get(storage, document.id);
  if (current.revision !== expectedRevision || document.revision !== expectedRevision + 1) return yield* Effect.fail(new RevisionConflict());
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

// Opening a legacy entry adds only its history; Markdown, revision and even an absent save time stay untouched.
export function syncStorage(storage: Storage, id: DocumentId) {
  const key = documentKey(id), read = () => {
    const raw = storage.getItem(key);
    if (raw === null) return null;
    const document = Option.getOrThrow(decodeRecord(raw));
    if (document.id !== id) throw new RepositoryError();
    const fields = JSON.parse(raw), sync: unknown = fields.sync;
    return { document, raw, fields, sync: typeof sync === "string" ? sync : null };
  };
  const required = storageIO(() => { const entry = read(); if (!entry) throw new RepositoryError(); return entry; });
  const exitPrefix = `${key}:exit:`;
  const exits = () => exitNames(storage, key);
  // A closing writer owns its immutable key. Only a locked, successful fold may remove it.
  const collect = (history: SyncHistory, names: string[]) => {
    for (const name of names) {
      const raw = storage.getItem(name);
      if (raw === null) continue;
      const draft = Option.getOrNull(decodeRecord(raw)), record: unknown = draft && JSON.parse(raw).sync;
      if (draft?.id !== id || typeof record !== "string" || !history.mergeRecord(record)) backup(storage, key, raw);
    }
  };
  const clear = (names: string[]) => {
    try { for (const name of names) storage.removeItem(name); } catch { /* Already folded; replay is idempotent if cleanup must wait. */ }
  };
  const keep = (draft?: { markdown: string; sync?: string }) => storageIO(() => {
    const entry = read();
    if (entry) backup(storage, key, entry.raw);
    if (draft) backup(storage, key, JSON.stringify({ ...entry?.document, id, ...draft }));
  });
  function readHistory(record: unknown, open: OpenHistory) {
    try { return typeof record === "string" ? open(record) : null; } catch { return null; }
  }
  function firstReadableExit(names: string[], open: OpenHistory) {
    for (const name of names) {
      const raw = storage.getItem(name); if (raw === null) continue;
      const document = Option.getOrNull(decodeRecord(raw));
      const history = document?.id === id && readHistory(JSON.parse(raw).sync, open);
      if (document && history) return { document, history };
      backup(storage, key, raw);
    }
    return null;
  }
  return {
    restoreCheckpoint: (draft: Document | null, record: string | null, seed: (text: string) => string, open: OpenHistory) =>
      withStorageLock(key, storageIO(() => {
        const raw = storage.getItem(key);
        if (raw !== null && Option.getOrNull(decodeRecord(raw))?.id === id) return true; // Repaired while the lock was queued.
        const exit = firstReadableExit(exits(), open), history = exit?.history ?? readHistory(record, open);
        const source = exit?.document ?? draft;
        if (history && source) {
          try {
            if (raw !== null) backup(storage, key, raw);
            storage.setItem(key, JSON.stringify({ ...source, ...history.snapshot() }));
          } finally { history.destroy(); }
          return true;
        }
        if (raw === null && draft) { storage.setItem(key, JSON.stringify({ ...draft, sync: record ?? seed(draft.markdown) })); return true; }
        if (draft && record !== null) backup(storage, key, JSON.stringify({ ...draft, sync: record }));
        return false;
      })),
    prepare: (seed: (text: string) => string, open: OpenHistory, tabRecord: string | null = null) => Effect.gen(function*() {
      const entry = yield* required;
      if ("sync" in entry.fields && !(yield* storageIO(exits)).length) return { ...entry, recovered: false, previousDraft: null };
      return yield* withStorageLock(key, Effect.flatMap(required, latest => storageIO(() => {
        const names = exits(), legacy = !("sync" in latest.fields), record = latest.sync;
        const primary = readHistory(record, open);
        // A legacy entry may already have a newer checkpoint. Never seed a competing lineage over it.
        const history = primary ?? (legacy ? readHistory(tabRecord, open) : null) ?? firstReadableExit(names, open)?.history;
        const recovered = !primary && !!history;
        if (history) {
          try {
            if (recovered) backup(storage, key, latest.raw);
            collect(history, names);
            const { markdown, sync } = history.snapshot();
            if (sync !== record || legacy) {
              const next = editDocument(latest.document, markdown);
              storage.setItem(key, JSON.stringify({ ...latest.fields, ...next, sync, ...(next !== latest.document && { savedAt: Date.now() }) }));
            }
            clear(names);
          } finally { history.destroy(); }
        } else if (legacy) {
          storage.setItem(key, JSON.stringify({ ...latest.fields, sync: seed(latest.document.markdown) }));
          clear(names); // Each unreadable exit was backed up by firstReadableExit.
        }
        return { ...read()!, recovered, previousDraft: recovered ? latest.document.markdown : null };
      })));
    }),
    backup: keep,
    // Protect the live draft before the first await: pagehide can arrive while the lock is queued.
    adopt: (history: SyncHistory, local: (() => SyncSnapshot) | null, current: () => boolean) => Effect.andThen(local ? keep(local()) : Effect.void, withStorageLock(key, storageIO(() => {
      if (!current()) throw new RepositoryError();
      const entry = read();
      if (entry && !(entry.sync && history.mergeRecord(entry.sync))) backup(storage, key, entry.raw);
      const names = exits(); collect(history, names);
      const { markdown, sync } = history.snapshot(), revision = Revision.make(entry ? entry.document.revision + 1 : 0);
      const document = { id, markdown, revision };
      storage.setItem(key, JSON.stringify({ ...document, sync, savedAt: Date.now() }));
      if (!entry) { try { storage.setItem(currentKey, id); } catch { /* The address still opens the committed document. */ } }
      clear(names);
      return document;
    }))),
    save: (base: Document, history: SyncHistory, current: () => boolean, exit: boolean) => {
      if (exit) return saveMerged(base, history, required, (next, sync) => storageIO(() => {
        if (exits().length >= 32) throw new RepositoryError(); // Refuse rather than evict another closing writer's unmerged text.
        storage.setItem(`${exitPrefix}${crypto.randomUUID()}`, JSON.stringify({ ...next, sync, savedAt: Date.now() }));
      }), current);
      const operation = saveMerged(base, history, required, (next, sync, prior: SyncEntry) => Effect.flatMap(required, (now): Effect.Effect<void, RevisionConflict | RepositoryError> => {
        if (now.document.revision !== prior.document.revision || now.sync !== prior.sync) return Effect.fail(new RevisionConflict());
        return storageIO(() => storage.setItem(key, JSON.stringify({ ...now.fields, ...next, sync,
          ...(next.revision !== prior.document.revision && { savedAt: Date.now() }) })));
      }), current).pipe(Effect.tapErrorTag("RevisionConflict", () => storageIO(() => {
        const entry = read(); if (entry) backup(storage, key, entry.raw);
      })));
      return withStorageLock(key, Effect.gen(function*() {
        const names = yield* storageIO(exits);
        yield* storageIO(() => collect(history, names));
        const saved = yield* operation;
        yield* storageIO(() => clear(names));
        return saved;
      }));
    },
  };
}

export function makeLocalStorageRepository(storage: Storage, seed?: (text: string) => string): typeof DocumentRepository.Service {
  return {
    get: id => get(storage, id),
    create: document => withStorageLock(documentKey(document.id), Effect.gen(function*() {
      const raw = yield* storageIO(() => storage.getItem(documentKey(document.id)));
      if (raw !== null) return yield* Effect.fail(new DocumentAlreadyExists());
      return yield* write(storage, document, yield* Clock.currentTimeMillis, seed?.(document.markdown));
    })),
    save: (document, expectedRevision, beforeWrite = Effect.void) => withStorageLock(documentKey(document.id),
      Effect.andThen(beforeWrite, saveRecord(storage, document, expectedRevision))),
    list: () => list(storage),
    // The port's history pair, in the record format syncStorage keeps; the browser editor itself still saves through syncStorage.
    getEntry: id => Effect.gen(function*() {
      const raw = yield* storageIO(() => storage.getItem(documentKey(id)));
      if (raw === null) return yield* Effect.fail(new DocumentNotFound());
      const document = Option.getOrNull(decodeRecord(raw)), sync: unknown = document && JSON.parse(raw).sync;
      if (document?.id !== id) return yield* Effect.fail(new RepositoryError());
      return { document, sync: typeof sync === "string" ? sync : null };
    }),
    saveEntry: (document, sync, expectedRevision) => withStorageLock(documentKey(document.id), Effect.gen(function*() {
      const current = yield* get(storage, document.id), key = documentKey(document.id);
      const fields = yield* storageIO(() => JSON.parse(storage.getItem(key)!));
      const first = document.revision === expectedRevision && typeof fields.sync !== "string" && document.markdown === current.markdown;
      if (current.revision !== expectedRevision || (document.revision !== expectedRevision + 1 && !first)) return yield* Effect.fail(new RevisionConflict());
      if (!first) return yield* write(storage, document, yield* Clock.currentTimeMillis, sync);
      yield* storageIO(() => storage.setItem(key, JSON.stringify({ ...fields, sync })));
      return document;
    })),
  };
}
