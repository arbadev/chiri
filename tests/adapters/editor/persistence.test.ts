import { Effect } from "effect";
import { expect, test, vi } from "vitest";
import { documentRepositoryContract } from "../../contract/document-repository";
import { document, otherId } from "../../fixtures/eng-2";
import { recordEdit } from "../../../src/application/documents";
import { openCurrentDocument, openSessionDocument } from "../../../src/composition/browser";
import { makeLocalStorageRepository } from "../../../src/adapters/outbound/document/local-storage";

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

documentRepositoryContract("local storage", () => makeLocalStorageRepository(freshStorage()));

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
