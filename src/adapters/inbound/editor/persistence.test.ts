import { Effect } from "effect";
import { expect, test } from "vitest";
import { documentRepositoryContract } from "../../../../tests/contract/document-repository";
import { document, otherId } from "../../../../tests/fixtures/eng-2";
import { recordEdit } from "../../../application/documents";
import { openCurrentDocument } from "../../../composition/browser";
import { makeLocalStorageRepository } from "../../outbound/document/local-storage";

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
