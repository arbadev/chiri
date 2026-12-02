import { Effect } from "effect";
import { expect, test, vi } from "vitest";
import { makeInMemoryRepository } from "../../../src/adapters/outbound/document/in-memory";
import { createDocument } from "../../../src/application/document-library";
import { recordEdit } from "../../../src/application/documents";
import { openDocumentLibrary, openSessionDocument } from "../../../src/composition/browser";
import { Revision, type Document } from "../../../src/domain/model";
import { document, otherId } from "../../fixtures/eng-2";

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
const contents = (storage: Storage) => Object.fromEntries(Array.from({ length: storage.length }, (_, i) => [storage.key(i)!, storage.getItem(storage.key(i)!)]));
const store = (storage: Storage, stored: Document) => storage.setItem(`chiri:document:${stored.id}`, JSON.stringify(stored));
const storagePage = () => ({ memory: makeInMemoryRepository(), unavailable: false });
const denied = (): Storage => { throw Error("denied"); };

test("an address opens its own document, which becomes the one this browser had open last; a missing one is never created", async () => {
  const storage = freshStorage(), tab = freshStorage(), other = { ...document, id: otherId, markdown: "# Other" };
  store(storage, document);
  store(storage, other);
  storage.setItem("chiri:current-document", other.id);
  const open = (at = document.id) => openSessionDocument("starter", () => storage, () => tab, storagePage(), at);
  expect(await Effect.runPromise(open())).toMatchObject({ document, address: document.id, draft: null, recovered: false, unavailable: false });
  expect(storage.getItem("chiri:current-document")).toBe(document.id);
  // Opening the document the pointer already names writes nothing.
  const writes = vi.spyOn(storage, "setItem");
  expect((await Effect.runPromise(open())).document).toEqual(document);
  expect(writes).not.toHaveBeenCalled();
  const before = contents(storage);
  storage.removeItem(`chiri:document:${other.id}`);
  const gone = contents(storage);
  expect((await Effect.runPromise(Effect.flip(open(other.id))))._tag).toBe("DocumentNotFound");
  expect(contents(storage)).toEqual(gone);
  expect(before).toMatchObject({ "chiri:current-document": document.id });
});

test("at an address the tab draft, its conflict and the exit save are the pointer path's", async () => {
  const storage = freshStorage(), tab = freshStorage(), draft = { ...document, markdown: "not saved yet" };
  store(storage, document);
  tab.setItem(`chiri:pending:${document.id}`, JSON.stringify(draft));
  const opened = await Effect.runPromise(openSessionDocument("starter", () => storage, () => tab, storagePage(), document.id));
  expect(opened).toMatchObject({ document, draft, unavailable: false });
  const viaPointer = await Effect.runPromise(openSessionDocument("starter", () => storage, () => tab));
  expect(viaPointer).toMatchObject({ document, draft, address: document.id, unavailable: false });
  if (!("saveOnLeave" in opened)) throw Error("an address in storage opens with an exit save");
  Effect.runSync(opened.checkpoint({ ...draft, markdown: "later still" }));
  expect(JSON.parse(tab.getItem(`chiri:pending:${document.id}`)!)).toMatchObject({ markdown: "later still" });
  const next = { ...document, markdown: "saved on leaving", revision: Revision.make(document.revision + 1) };
  expect(Effect.runSync(opened.saveOnLeave(next, document.revision))).toEqual(next);
  // Never over a different committed revision: a second exit save from the same base is a conflict.
  expect(Effect.runSync(Effect.flip(opened.saveOnLeave({ ...next, markdown: "from another tab" }, document.revision)))._tag).toBe("RevisionConflict");
  expect(JSON.parse(storage.getItem(`chiri:document:${document.id}`)!)).toMatchObject(next);
});

test("a damaged record at an address is backed up and a new document opens from this tab's draft, as on the pointer path", async () => {
  const storage = freshStorage(), tab = freshStorage();
  storage.setItem(`chiri:document:${document.id}`, "not JSON");
  tab.setItem(`chiri:pending:${document.id}`, JSON.stringify({ ...document, markdown: "my last edits" }));
  const opened = await Effect.runPromise(openSessionDocument("starter", () => storage, () => tab, storagePage(), document.id));
  expect(opened).toMatchObject({ document: { markdown: "my last edits", revision: 0 }, recovered: true, unavailable: false });
  expect(opened.document.id).not.toBe(document.id);
  expect(opened.address).toBe(opened.document.id);
  expect(storage.getItem("chiri:current-document")).toBe(opened.document.id);
  expect(Object.entries(contents(storage)).filter(([key]) => key.includes(":backup:")).map(([, kept]) => kept)).toEqual(["not JSON"]);
  expect(tab.getItem(`chiri:pending:${document.id}`)).toBeNull();
});

test("a damaged record at an address this browser did not open last, with no draft in this tab, opens nothing and makes nothing", async () => {
  const storage = freshStorage(), tab = freshStorage();
  storage.setItem(`chiri:document:${document.id}`, "not JSON");
  storage.setItem("chiri:current-document", otherId);
  const open = () => Effect.runPromise(Effect.flip(openSessionDocument("starter", () => storage, () => tab, storagePage(), document.id)));
  expect((await open())._tag).toBe("DocumentNotFound");
  expect((await open())._tag).toBe("DocumentNotFound");
  expect(Object.keys(contents(storage)).filter(key => !key.includes(":backup:")).sort()).toEqual(["chiri:current-document", `chiri:document:${document.id}`]);
  expect(storage.getItem("chiri:current-document")).toBe(otherId);
});

test("a page that cannot store keeps its documents in one memory, which the library shares", async () => {
  const tab = freshStorage(), memory = makeInMemoryRepository();
  const library = await Effect.runPromise(openDocumentLibrary(denied, memory));
  expect(library.unavailable).toBe(true);
  const page = { memory, unavailable: true }, open = (at?: Document["id"]) => openSessionDocument("starter", denied, () => tab, page, at);
  // The starter only this page holds keeps the root's address: no address would find it after a reload.
  const root = await Effect.runPromise(open());
  expect(root).toMatchObject({ document: { markdown: "starter", revision: 0 }, address: null, unavailable: true });
  // The root reopens it, with the writer's text, for as long as the page lives.
  const written = await Effect.runPromise(recordEdit(root.document, "starter, written on").pipe(Effect.provide(root.repository)));
  expect((await Effect.runPromise(open())).document).toEqual(written);
  const created = await Effect.runPromise(createDocument("# Made here").pipe(Effect.provide(library.layer)));
  expect(await Effect.runPromise(open(created.id))).toMatchObject({ document: created, address: created.id, unavailable: true });
  expect((await Effect.runPromise(open(root.document.id))).document).toEqual(written);
  // With the store refused, an address nothing here holds cannot be told apart from a missing one: storage fails.
  expect((await Effect.runPromise(Effect.flip(open(otherId))))._tag).toBe("RepositoryError");
  expect(tab.length).toBe(0);
});

test("without locks, an address opens what this tab can still read of its document, keeps it in memory and writes nothing", async () => {
  const storage = freshStorage(), tab = freshStorage(), draft = { ...document, markdown: "only in this tab" };
  store(storage, document);
  tab.setItem(`chiri:pending:${document.id}`, JSON.stringify(draft));
  vi.stubGlobal("navigator", {});
  try {
    const memory = makeInMemoryRepository();
    expect((await Effect.runPromise(openDocumentLibrary(() => storage, memory))).unavailable).toBe(true);
    const writes = [vi.spyOn(storage, "setItem"), vi.spyOn(tab, "setItem"), vi.spyOn(storage, "removeItem")];
    const open = () => Effect.runPromise(openSessionDocument("starter", () => storage, () => tab, { memory, unavailable: true }, document.id));
    expect(await open()).toMatchObject({ document: draft, draft, address: document.id, unavailable: true });
    // Opened again in this page, it is as this page left it, even once the tab's copy is gone.
    tab.clear();
    expect((await open()).document).toEqual(draft);
    // The store is readable here, so an address it does not hold is simply missing.
    expect((await Effect.runPromise(Effect.flip(openSessionDocument("starter", () => storage, () => tab, { memory, unavailable: true }, otherId))))._tag).toBe("DocumentNotFound");
    for (const write of writes) expect(write).not.toHaveBeenCalled();
    expect(JSON.parse(storage.getItem(`chiri:document:${document.id}`)!)).toEqual(document);
  } finally { vi.unstubAllGlobals(); }
});

test("the root, without locks, reopens this page's own copy and not an older draft the tab still holds", async () => {
  const storage = freshStorage(), tab = freshStorage(), older = { ...document, markdown: "an older draft in this tab" };
  store(storage, document);
  storage.setItem("chiri:current-document", document.id);
  tab.setItem(`chiri:pending:${document.id}`, JSON.stringify(older));
  vi.stubGlobal("navigator", {});
  try {
    const page = { memory: makeInMemoryRepository(), unavailable: true }, open = () => Effect.runPromise(openSessionDocument("starter", () => storage, () => tab, page));
    const first = await open();
    expect(first).toMatchObject({ document: older, draft: older, address: document.id, unavailable: true });
    const written = await Effect.runPromise(recordEdit(first.document, "written in this page").pipe(Effect.provide(first.repository)));
    expect(await open()).toMatchObject({ document: written, draft: null, address: document.id });
  } finally { vi.unstubAllGlobals(); }
});
