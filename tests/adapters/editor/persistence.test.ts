import { readFileSync } from "node:fs";
import { Effect, type Layer } from "effect";
import { TestClock } from "effect/testing";
import { expect, test, vi } from "vitest";
import { documentRepositoryContract } from "../../contract/document-repository";
import { document, otherId } from "../../fixtures/eng-2";
import { createDocument, listDocuments, openDocument } from "../../../src/application/document-library";
import { recordEdit } from "../../../src/application/documents";
import { openCurrentDocument, openDocumentLibrary, openSessionDocument } from "../../../src/composition/browser";
import { makeLocalStorageRepository, saveRecord, tabCheckpoint } from "../../../src/adapters/outbound/document/local-storage";
import { DocumentId, Revision } from "../../../src/domain/model";

function freshStorage(): Storage {
  const entries = new Map<string, string>();
  return {
    get length() { return entries.size; },
    key: i => Array.from(entries.keys())[i] ?? null,
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => { entries.set(key, value); },
    removeItem: key => { entries.delete(key); },
    clear: () => { entries.clear(); },
  };
}

documentRepositoryContract("local storage", () => makeLocalStorageRepository(freshStorage()), () => {
  const shared = freshStorage();
  return [makeLocalStorageRepository(shared), makeLocalStorageRepository(shared)];
});

test("open, edit once, and reopen the same revision from a fresh browser composition", async () => {
  const storage = freshStorage();
  const open = () => Effect.runPromise(openCurrentDocument("# Starter", () => storage, freshStorage));
  const first = await open();
  expect(first).toMatchObject({ document: { markdown: "# Starter", revision: 0 }, recovered: false });
  const edited = await Effect.runPromise(recordEdit(first.document, "an edit").pipe(Effect.provide(first.repository)));
  expect(edited).toEqual({ id: first.document.id, markdown: "an edit", revision: 1 });
  expect((await open()).document).toEqual(edited);
});

test("overlapping first opens share one pointer; only one of two queued saves wins", async () => {
  const storage = freshStorage();
  const open = () => Effect.runPromise(openCurrentDocument("starter", () => storage, freshStorage));
  const [a, b] = await Promise.all([open(), open()]);
  expect(a.document).toEqual(b.document);
  expect(storage.length).toBe(2);
  const key = `chiri:document:${a.document.id}`;
  const saves = await navigator.locks.request(key, async () => {
    const saves = [a, b].map((tab, i) => Effect.runPromise(recordEdit(tab.document, `tab ${i}`).pipe(
      Effect.provide(tab.repository), Effect.result,
    )));
    const queue = await navigator.locks.query();
    expect(queue.pending?.filter(lock => lock.name === key)).toHaveLength(2);
    return saves;
  });
  const outcomes = await Promise.all(saves);
  expect(outcomes).toMatchObject([{ success: { revision: 1, markdown: "tab 0" } }, { failure: { _tag: "RevisionConflict" } }]);
  expect((await open()).document.markdown).toBe("tab 0");
});

test.each(["not JSON", JSON.stringify({ ...document, revision: -1 }), JSON.stringify({ ...document, id: otherId })])(
  "unreadable or misfiled record is backed up verbatim before a fresh document is opened", async raw => {
    const storage = freshStorage();
    const key = `chiri:document:${document.id}`;
    storage.setItem("chiri:current-document", document.id);
    storage.setItem(key, raw);
    const next = await Effect.runPromise(openCurrentDocument("starter", () => storage, freshStorage));
    expect(next).toMatchObject({ document: { revision: 0, markdown: "starter" }, recovered: true });
    expect(next.document.id).not.toBe(document.id);
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)!);
    const backup = keys.find(k => k.startsWith(`${key}:backup:`));
    expect(backup && storage.getItem(backup)).toBe(raw);
    expect(storage.getItem(key)).toBe(raw);
    expect(storage.getItem("chiri:current-document")).toBe(next.document.id);
  },
);

test.each([
  ["{unreadable", "{unreadable"],
  [JSON.stringify({ ...document, revision: -1, markdown: "My **original** words." }), "My **original** words."],
  [JSON.stringify({ ...document, id: otherId, markdown: "Another document's words." }), null],
] as const)("a backed-up primary or tab draft offers its original text, never another id's: %s", async (raw, previousDraft) => {
  for (const primary of [true, false]) {
    const storage = freshStorage(), tab = freshStorage();
    storage.setItem("chiri:current-document", document.id);
    storage.setItem(`chiri:document:${document.id}`, primary ? raw : JSON.stringify(document));
    if (!primary) tab.setItem(`chiri:pending:${document.id}`, raw);
    expect(await Effect.runPromise(openCurrentDocument("starter", () => storage, () => tab))).toMatchObject({ previousDraft });
  }
});

test.each([
  ["{raw private words", null], [JSON.stringify({ markdown: "private words" }), null],
  [JSON.stringify({ id: 123, markdown: "private words" }), null],
  [JSON.stringify({ id: document.id, revision: -1, markdown: "my words" }), "my words"],
] as const)("a damaged shared checkpoint stays backed up, but only a matching id may offer its words: %s", (raw, previousDraft) => {
  const storage = freshStorage(), prefix = "chiri:shared-pending:", key = prefix + document.id;
  storage.setItem(key, raw);
  const read = Effect.runSync(tabCheckpoint(storage, document.id, prefix).read);
  expect(read).toMatchObject({ recovered: true, previousDraft });
  expect(storage.getItem(key)).toBe(raw); // Opening another address cannot consume this notice.
  if (!read.clearRecovered) throw Error("no damaged checkpoint to acknowledge");
  storage.setItem(key, "newer checkpoint"); Effect.runSync(read.clearRecovered);
  expect(storage.getItem(key)).toBe("newer checkpoint");
  storage.setItem(key, raw); Effect.runSync(read.clearRecovered);
  expect(storage.getItem(key)).toBeNull(); expect(storage.getItem(storage.key(0)!)).toBe(raw);
});

test("invalid current pointer is preserved; storage denial never masquerades as a missing record", async () => {
  const storage = freshStorage();
  storage.setItem("chiri:current-document", "bad pointer");
  const recovered = await Effect.runPromise(openCurrentDocument("starter", () => storage, freshStorage));
  expect(recovered.recovered).toBe(true);
  expect(Array.from({ length: storage.length }, (_, i) => storage.getItem(storage.key(i)!))).toContain("bad pointer");
  expect((await Effect.runPromise(Effect.flip(openCurrentDocument("starter", () => { throw Error("denied"); }))))._tag).toBe("RepositoryError");
});

test("a hidden-tab checkpoint survives immediate refresh without changing the committed record or another tab", async () => {
  const storage = freshStorage(), tab = freshStorage();
  const open = (scratch = tab) => Effect.runPromise(openCurrentDocument("starter", () => storage, () => scratch));
  const first = await open();
  const draft = { ...first.document, markdown: "not yet committed" };
  Effect.runSync(first.checkpoint(draft));
  expect(await open()).toMatchObject({ document: first.document, draft });
  expect((await open(freshStorage())).draft).toBeNull();
  Effect.runSync(first.checkpoint(null));
  expect((await open()).draft).toBeNull();
});

test.each(["no locks", "denied tab store"])("%s shows the last committed text without pretending it is safe to save", async failure => {
  const storage = freshStorage();
  const first = await Effect.runPromise(openCurrentDocument("existing work", () => storage, freshStorage));
  const set = vi.spyOn(storage, "setItem");
  if (failure === "no locks") vi.stubGlobal("navigator", {});
  try {
    const opened = await Effect.runPromise(openCurrentDocument("starter", () => storage, () => {
      if (failure === "denied tab store") throw Error("denied");
      return freshStorage();
    }));
    expect(opened).toMatchObject({ document: first.document, unavailable: true });
    expect(set).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});

test.each(["broken", null])("a valid tab draft survives a damaged or missing committed record (%s)", async raw => {
  const storage = freshStorage(), tab = freshStorage();
  storage.setItem("chiri:current-document", document.id);
  if (raw) storage.setItem(`chiri:document:${document.id}`, raw);
  tab.setItem(`chiri:pending:${document.id}`, JSON.stringify({ ...document, markdown: "my last edits" }));
  const open = () => Effect.runPromise(openCurrentDocument("starter", () => storage, () => tab));
  const result = await open();
  expect(result.document.markdown).toBe("my last edits");
  expect((await open()).document).toEqual(result.document);
  expect(tab.getItem(`chiri:pending:${document.id}`)).toBeNull();
  if (raw) expect(Array.from({ length: storage.length }, (_, i) => storage.getItem(storage.key(i)!))).toContain(raw);
});

test.each(["lock denied", "backup full"])("%s still opens this tab's copyable draft without changing either store", async mode => {
  const storage = freshStorage(), tab = freshStorage(), draft = { ...document, markdown: "newer tab text" };
  storage.setItem("chiri:current-document", document.id);
  storage.setItem(`chiri:document:${document.id}`, mode === "backup full" ? "broken" : JSON.stringify(document));
  tab.setItem(`chiri:pending:${document.id}`, JSON.stringify(draft));
  storage.setItem = () => { throw Error("quota"); };
  if (mode === "lock denied") vi.stubGlobal("navigator", {});
  try {
    expect(await Effect.runPromise(openCurrentDocument("starter", () => storage, () => tab))).toMatchObject({ document: draft, unavailable: true });
    expect(storage.length).toBe(2);
    expect(tab.getItem(`chiri:pending:${document.id}`)).toBe(JSON.stringify(draft));
  } finally { vi.unstubAllGlobals(); }
});

test("a memory session starts from the last readable tab draft and never writes it back", async () => {
  const storage = freshStorage(), tab = freshStorage(), draft = { ...document, markdown: "my uncommitted text" };
  storage.setItem("chiri:current-document", document.id);
  storage.setItem(`chiri:document:${document.id}`, JSON.stringify(document));
  tab.setItem(`chiri:pending:${document.id}`, JSON.stringify(draft));
  vi.stubGlobal("navigator", {});
  try {
    const opened = await Effect.runPromise(openSessionDocument("starter", () => storage, () => tab));
    expect(opened).toMatchObject({ unavailable: true, document: draft, draft });
    const edit = await Effect.runPromise(recordEdit(opened.document, "memory edit").pipe(Effect.provide(opened.repository)));
    expect(edit.revision).toBe(document.revision + 1);
    expect(storage.getItem(`chiri:document:${document.id}`)).toBe(JSON.stringify(document));
    expect(tab.getItem(`chiri:pending:${document.id}`)).toBe(JSON.stringify(draft));
  } finally { vi.unstubAllGlobals(); }
});

test.each(["multiple", "misfiled", "invalid"])('without a readable pointer, %s tab checkpoints are neither opened nor changed', async kind => {
  const tab = freshStorage(), key = `chiri:pending:${document.id}`;
  const raw = kind === "invalid" ? "broken" : JSON.stringify(kind === "misfiled" ? { ...document, id: otherId } : document);
  tab.setItem(key, raw);
  if (kind === "multiple") tab.setItem(`chiri:pending:${otherId}`, JSON.stringify({ ...document, id: otherId }));
  const opened = await Effect.runPromise(openSessionDocument("starter", () => { throw Error("denied"); }, () => tab));
  expect(opened).toMatchObject({ unavailable: true, draft: null, document: { markdown: "starter" } });
  expect(tab.getItem(key)).toBe(raw);
  expect(tab.length).toBe(kind === "multiple" ? 2 : 1);
});

test("an unavailable but already committed checkpoint is not reported as a tab-only draft", async () => {
  const storage = freshStorage(), tab = freshStorage();
  storage.setItem("chiri:current-document", document.id);
  storage.setItem(`chiri:document:${document.id}`, JSON.stringify(document));
  tab.setItem(`chiri:pending:${document.id}`, JSON.stringify(document));
  vi.stubGlobal("navigator", {});
  try {
    expect(await Effect.runPromise(openCurrentDocument("starter", () => storage, () => tab))).toMatchObject({ document, draft: null, unavailable: true });
  } finally { vi.unstubAllGlobals(); }
});

test("backup failure leaves the pointer and original untouched", async () => {
  const storage = freshStorage();
  const key = `chiri:document:${document.id}`;
  storage.setItem("chiri:current-document", document.id);
  storage.setItem(key, "broken");
  storage.setItem = () => { throw Error("quota"); };
  expect((await Effect.runPromise(Effect.flip(openCurrentDocument("starter", () => storage, freshStorage))))._tag).toBe("RepositoryError");
  expect(storage.getItem("chiri:current-document")).toBe(document.id);
  expect(storage.getItem(key)).toBe("broken");
  expect(storage.length).toBe(2);
});

const within = <R>(library: { layer: Layer.Layer<R> }) =>
  <A, E>(program: Effect.Effect<A, E, R>) => Effect.runPromise(program.pipe(Effect.provide(library.layer)));
const contents = (storage: Storage) => Object.fromEntries(Array.from({ length: storage.length }, (_, i) => [storage.key(i)!, storage.getItem(storage.key(i)!)]));

test("the document library creates, lists and opens documents in this browser's storage, for this page and the next", async () => {
  const storage = freshStorage();
  const library = await Effect.runPromise(openDocumentLibrary(() => storage));
  expect(library.unavailable).toBe(false);
  const [first, second] = await Effect.runPromise(Effect.gen(function*() {
    const first = yield* createDocument();
    yield* TestClock.adjust("1 second");
    const second = yield* createDocument("# Second\n\nText.");
    expect(yield* listDocuments()).toEqual([{ id: second.id, title: "Second", opening: "Text.", savedAt: 1000 }, { id: first.id, title: null, opening: "", savedAt: 0 }]);
    expect((yield* Effect.flip(openDocument(otherId)))._tag).toBe("DocumentNotFound");
    return [first, second] as const;
  }).pipe(Effect.provide(library.layer), Effect.provide(TestClock.layer())));
  const reloaded = within(await Effect.runPromise(openDocumentLibrary(() => storage)));
  expect(await reloaded(openDocument(first.id))).toEqual(first);
  expect(await reloaded(openDocument(second.id))).toEqual(second);
  expect(storage.length).toBe(2);
});

test.each(["denied storage", "refused writes", "plain HTTP"])("with %s the library keeps this page's documents in memory and writes nothing", async mode => {
  const storage = freshStorage();
  const set = vi.spyOn(storage, "setItem");
  if (mode === "refused writes") set.mockImplementation(() => { throw new DOMException("Full", "QuotaExceededError"); });
  if (mode === "plain HTTP") {
    vi.stubGlobal("navigator", {});
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
  }
  try {
    const library = await Effect.runPromise(openDocumentLibrary(mode === "denied storage" ? () => { throw Error("denied"); } : () => storage));
    expect(library.unavailable).toBe(true);
    const run = within(library);
    const created = await run(createDocument("# Kept in memory"));
    expect(await run(listDocuments())).toEqual([{ id: created.id, title: "Kept in memory", opening: "", savedAt: expect.any(Number) }]);
    expect(await run(openDocument(created.id))).toEqual(created);
    expect(storage.length).toBe(0);
    if (mode !== "refused writes") expect(set).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(crypto, "randomUUID");
  }
});

// Bytes written by main's openCurrentDocument and recordEdit at the commit the fixture names.
const main = JSON.parse(readFileSync("tests/fixtures/storage/main-a3da51e.json", "utf8")) as Record<"single" | "misfiled", Record<string, string>>;
const storageFrom = (entries: Record<string, string>) => {
  const storage = freshStorage();
  for (const [key, value] of Object.entries(entries)) storage.setItem(key, value);
  return storage;
};

test("a full store keeps serving the documents it holds, and refuses a new one with a typed failure", async () => {
  const storage = storageFrom(main.single), before = contents(storage);
  const id = DocumentId.make(storage.getItem("chiri:current-document")!);
  vi.spyOn(storage, "setItem").mockImplementation(() => { throw new DOMException("Full", "QuotaExceededError"); });
  const library = await Effect.runPromise(openDocumentLibrary(() => storage));
  expect(library.unavailable).toBe(false);
  const run = within(library);
  expect((await run(listDocuments())).map(entry => entry.id)).toEqual([id]);
  expect(await run(openDocument(id))).toEqual(JSON.parse(before[`chiri:document:${id}`]!));
  expect((await run(Effect.flip(createDocument())))._tag).toBe("RepositoryError");
  expect(contents(storage)).toEqual(before);
});

// Runs at a fixed time on the test clock.
const at = <R>(millis: number, layer: Layer.Layer<R>) => <A, E>(program: Effect.Effect<A, E, R>) =>
  Effect.runPromise(TestClock.setTime(millis).pipe(Effect.andThen(program), Effect.provide(layer), Effect.provide(TestClock.layer())));

test("main's single document lists with the same id, revision and text; the page opens it as before, and its next save gives it a time", async () => {
  const storage = storageFrom(main.single);
  const id = DocumentId.make(storage.getItem("chiri:current-document")!), key = `chiri:document:${id}`;
  const record = JSON.parse(storage.getItem(key)!);
  const { layer } = await Effect.runPromise(openDocumentLibrary(() => storage));
  expect(await at(1000, layer)(listDocuments())).toEqual([{ id, title: "A shelf for spare seeds", opening: "We use the seed shelf by the kitchen door this spring.", savedAt: null }]);
  expect(await at(1000, layer)(openDocument(id))).toEqual(record);
  const page = await Effect.runPromise(openCurrentDocument("starter", () => storage, freshStorage));
  expect(page).toMatchObject({ document: record, draft: null, recovered: false, unavailable: false });
  const edited = await at(5000, page.repository)(recordEdit(page.document, `${record.markdown}\n\nWritten after the upgrade.`));
  expect(JSON.parse(storage.getItem(key)!)).toEqual({ ...edited, savedAt: 5000 });
  const created = await at(6000, layer)(createDocument());
  expect(await at(6000, layer)(listDocuments())).toEqual([
    { id: created.id, title: null, opening: "", savedAt: 6000 },
    { id, title: "A shelf for spare seeds", opening: "We use the seed shelf by the kitchen door this spring.", savedAt: 5000 },
  ]);
  await at(7000, page.repository)(recordEdit(edited, `${edited.markdown} Again.`));
  expect((await at(7000, layer)(listDocuments())).map(entry => entry.savedAt)).toEqual([7000, 6000]);
  expect(storage.getItem("chiri:current-document")).toBe(id);
});

test("a document a tab on main saved again lists with a time once this version saves it", async () => {
  const storage = freshStorage();
  const { layer } = await Effect.runPromise(openDocumentLibrary(() => storage));
  const created = await at(1000, layer)(createDocument("# Shared"));
  const fromMain = { ...created, markdown: "# Shared, saved on main", revision: Revision.make(1) };
  storage.setItem(`chiri:document:${created.id}`, JSON.stringify(fromMain));
  expect(await at(2000, layer)(listDocuments())).toEqual([{ id: created.id, title: "Shared, saved on main", opening: "", savedAt: null }]);
  await at(3000, layer)(recordEdit(fromMain, "# Shared, saved here"));
  expect(await at(3000, layer)(listDocuments())).toEqual([{ id: created.id, title: "Shared, saved here", opening: "", savedAt: 3000 }]);
});

test("opening a damaged record again keeps one backup of it", async () => {
  const storage = storageFrom(main.misfiled), damaged = DocumentId.make("2f0d9d4e-0b8c-4c1e-9a43-6f4d1c2b7a10");
  storage.setItem(`chiri:document:${otherId}`, "not JSON");
  const run = within(await Effect.runPromise(openDocumentLibrary(() => storage)));
  for (let i = 0; i < 3; i++) {
    for (const id of [damaged, otherId]) expect((await run(Effect.flip(openDocument(id))))._tag).toBe("RepositoryError");
  }
  const backups = Object.entries(contents(storage)).filter(([key]) => key.includes(":backup:"));
  expect(backups.map(([key, value]) => [key.slice(0, key.indexOf(":backup:")), value])).toEqual([
    [`chiri:document:${damaged}`, main.misfiled[`chiri:document:${damaged}`]],
    [`chiri:document:${otherId}`, "not JSON"],
  ]);
});

test("records main backed up or misfiled are left alone, and only documents that open are listed", async () => {
  const storage = storageFrom(main.misfiled), before = contents(storage);
  const run = within(await Effect.runPromise(openDocumentLibrary(() => storage)));
  const current = storage.getItem("chiri:current-document")!;
  expect(await run(listDocuments())).toEqual([{ id: current, title: "Fresh draft", opening: "Written after recovery.", savedAt: null }]);
  expect(contents(storage)).toEqual(before);
});

test("the write barrier, the tab-conflict rule and the exit save each act on one document", async () => {
  const storage = freshStorage();
  const tab = async () => within(await Effect.runPromise(openDocumentLibrary(() => storage)));
  const here = await tab(), there = await tab(), late = await tab();
  const a = await here(createDocument("# A")), b = await here(createDocument("# B"));
  const key = `chiri:document:${a.id}`;
  const [queued] = await navigator.locks.request(key, async () => {
    const queued = here(recordEdit(a, "# A, queued"));
    expect(await there(recordEdit(b, "# B, saved"))).toMatchObject({ revision: 1 });
    expect(Effect.runSync(saveRecord(storage, { ...b, markdown: "# B, on exit", revision: Revision.make(2) }, Revision.make(1)))).toMatchObject({ revision: 2 });
    expect(JSON.parse(storage.getItem(key)!)).toMatchObject({ markdown: "# A", revision: 0 });
    return [queued];
  });
  expect(await queued).toMatchObject({ markdown: "# A, queued", revision: 1 });
  expect((await late(Effect.flip(recordEdit(a, "# A, late"))))._tag).toBe("RevisionConflict");
  expect(await there(openDocument(a.id))).toMatchObject({ markdown: "# A, queued", revision: 1 });
  expect(await there(openDocument(b.id))).toMatchObject({ markdown: "# B, on exit", revision: 2 });
});
