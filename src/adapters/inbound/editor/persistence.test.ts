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

test("open, edit once, and reopen the same revision from a fresh browser composition", () => {
  const storage = freshStorage();
  const open = () => Effect.runSync(openCurrentDocument("# Starter", () => storage));
  const first = open();
  expect(first).toMatchObject({ document: { markdown: "# Starter", revision: 0 }, recovered: false });
  const edited = Effect.runSync(recordEdit(first.document, "an edit").pipe(Effect.provide(first.repository)));
  expect(edited).toEqual({ id: first.document.id, markdown: "an edit", revision: 1 });
  expect(open().document).toEqual(edited);
});

test.each(["not JSON", JSON.stringify({ ...document, revision: -1 }), JSON.stringify({ ...document, id: otherId })])(
  "unreadable or misfiled record is backed up verbatim before a fresh document is opened", raw => {
    const storage = freshStorage();
    const key = `chiri:document:${document.id}`;
    storage.setItem("chiri:current-document", document.id);
    storage.setItem(key, raw);
    const next = Effect.runSync(openCurrentDocument("starter", () => storage));
    expect(next).toMatchObject({ document: { revision: 0, markdown: "starter" }, recovered: true });
    expect(next.document.id).not.toBe(document.id);
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)!);
    const backup = keys.find(k => k.startsWith(`${key}:backup:`));
    expect(backup && storage.getItem(backup)).toBe(raw);
    expect(storage.getItem(key)).toBe(raw);
    expect(storage.getItem("chiri:current-document")).toBe(next.document.id);
  },
);

test("invalid current pointer is preserved; storage denial never masquerades as a missing record", () => {
  const storage = freshStorage();
  storage.setItem("chiri:current-document", "bad pointer");
  const recovered = Effect.runSync(openCurrentDocument("starter", () => storage));
  expect(recovered.recovered).toBe(true);
  expect(Array.from({ length: storage.length }, (_, i) => storage.getItem(storage.key(i)!))).toContain("bad pointer");
  expect(Effect.runSync(Effect.flip(openCurrentDocument("starter", () => { throw Error("denied"); })))._tag).toBe("RepositoryError");
});

test("backup failure leaves the pointer and original untouched", () => {
  const storage = freshStorage();
  const key = `chiri:document:${document.id}`;
  storage.setItem("chiri:current-document", document.id);
  storage.setItem(key, "broken");
  storage.setItem = () => { throw Error("quota"); };
  expect(Effect.runSync(Effect.flip(openCurrentDocument("starter", () => storage)))._tag).toBe("RepositoryError");
  expect(storage.getItem("chiri:current-document")).toBe(document.id);
  expect(storage.getItem(key)).toBe("broken");
  expect(storage.length).toBe(2);
});
