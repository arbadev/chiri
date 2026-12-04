import { Clock, Effect, Result } from "effect";
import { TestClock } from "effect/testing";
import { describe, expect, test } from "vitest";
import type { DocumentRepository } from "../../src/application/ports/document-repository";
import { type Document, DocumentId, Revision } from "../../src/domain/model";
import { documentOpening } from "../../src/domain/title";
import { document, otherId } from "../fixtures/eng-2";

type Repository = typeof DocumentRepository.Service;

// A store other browsers write to creates a document only at revision 0, so a document at a later revision is
// created at 0 and saved up to it, as writers' saves bring a document there.
function seed(repo: Repository, doc: Document) {
  return Effect.gen(function*() {
    let stored = yield* repo.create({ ...doc, revision: Revision.make(0) });
    while (stored.revision < doc.revision) stored = yield* repo.save({ ...doc, revision: Revision.make(stored.revision + 1) }, stored.revision);
    return stored;
  });
}

// `openTwoTabs` opens two tabs on one new store; a store no other tab can reach hands out the same repository twice.
export function documentRepositoryContract(name: string, make: (clock?: Clock.Clock) => Repository, openTwoTabs = (clock?: Clock.Clock): readonly [Repository, Repository] => {
  const repo = make(clock);
  return [repo, repo];
}) {
  describe(`${name}: DocumentRepository`, () => {
    // Save times come from the Clock: a test clock that starts at 0 and moves only when told.
    const timed = <A, E>(program: Effect.Effect<A, E>) => Effect.runPromise(program.pipe(Effect.provide(TestClock.layer())));
    const third = { ...document, id: DocumentId.make("0d5f2c1e-7a43-4b8e-9f61-2c3d4e5f6a7b"), markdown: "Notes without a heading." };
    const next = (markdown: string, from = document) => ({ ...from, markdown, revision: Revision.make(from.revision + 1) });

    test("an empty store lists nothing", () => timed(Effect.gen(function*() {
      expect(yield* make(yield* Clock.Clock).list()).toEqual([]);
    })));

    test("a document lists with its id, the title from its opening heading and when it was saved", () => timed(Effect.gen(function*() {
      const repo = make(yield* Clock.Clock);
      yield* TestClock.adjust("1 second");
      // Created directly, at the revision every store takes: what the list shows here is what create itself stored.
      yield* repo.create({ ...document, revision: Revision.make(0) });
      expect(yield* repo.list()).toEqual([{ id: document.id, title: "📝 Notes", opening: "Deadlines are very important.", savedAt: 1000 }]);
    })));

    test("several documents list newest save first, and a save moves its document to the front", () => timed(Effect.gen(function*() {
      const repo = make(yield* Clock.Clock);
      for (const each of [document, { ...document, id: otherId }, third]) {
        yield* TestClock.adjust("1 second");
        yield* seed(repo, each);
      }
      expect((yield* repo.list()).map(({ id, savedAt }) => [id, savedAt])).toEqual([[third.id, 3000], [otherId, 2000], [document.id, 1000]]);
      yield* TestClock.adjust("1 second");
      yield* repo.save(next("# 📝 Notes, revised"), document.revision);
      expect((yield* repo.list()).map(({ id, savedAt }) => [id, savedAt])).toEqual([[document.id, 4000], [third.id, 3000], [otherId, 2000]]);
      expect(yield* repo.get(document.id)).toEqual(next("# 📝 Notes, revised"));
    })));

    test("the title changes when the opening heading changes, and is null without one; the opening follows the text", () => timed(Effect.gen(function*() {
      const repo = make(yield* Clock.Clock);
      const renamed = next("# Field notes\n\nDeadlines are very important.");
      const untitled = next("Deadlines first.\n\n# A later heading", renamed);
      yield* seed(repo, document);
      yield* repo.save(renamed, document.revision);
      expect((yield* repo.list()).map(({ title, opening }) => [title, opening])).toEqual([["Field notes", "Deadlines are very important."]]);
      yield* repo.save(untitled, renamed.revision);
      expect((yield* repo.list()).map(({ title, opening }) => [title, opening])).toEqual([[null, "Deadlines first."]]);
    })));

    test("each document lists with its first words after the title, bounded, and an empty one with neither title nor words", () => timed(Effect.gen(function*() {
      const repo = make(yield* Clock.Clock);
      const long = { ...third, revision: Revision.make(0), markdown: `# Long\n\n${"Seed swap notes ".repeat(40)}` };
      const empty = { ...document, id: otherId, revision: Revision.make(0), markdown: "" };
      yield* repo.create(long);
      yield* repo.create(empty);
      const listed = new Map((yield* repo.list()).map(summary => [summary.id, summary]));
      expect(listed.get(empty.id)).toMatchObject({ title: null, opening: "" });
      expect(listed.get(long.id)?.title).toBe("Long");
      expect(listed.get(long.id)?.opening).toBe(documentOpening(long.markdown));
      expect(listed.get(long.id)?.opening.length).toBeLessThanOrEqual(120);
      expect(long.markdown).toContain(listed.get(long.id)!.opening);
    })));

    test("a document created or saved in another tab appears in this tab's next list", () => timed(Effect.gen(function*() {
      const [here, there] = openTwoTabs(yield* Clock.Clock);
      yield* TestClock.adjust("1 second");
      yield* seed(here, third);
      expect(yield* here.list()).toEqual([{ id: third.id, title: null, opening: "Notes without a heading.", savedAt: 1000 }]);
      yield* TestClock.adjust("1 second");
      yield* seed(there, document);
      expect(yield* here.list()).toEqual([
        { id: document.id, title: "📝 Notes", opening: "Deadlines are very important.", savedAt: 2000 },
        { id: third.id, title: null, opening: "Notes without a heading.", savedAt: 1000 },
      ]);
      yield* TestClock.adjust("1 second");
      yield* there.save(next("# Saved over there", third), third.revision);
      expect((yield* here.list())[0]).toEqual({ id: third.id, title: "Saved over there", opening: "", savedAt: 3000 });
    })));

    test("create, get and save agree; other documents stay untouched", async () => {
      const repo = make();
      // Every store takes a new document at revision 0.
      const created = { ...document, revision: Revision.make(0) }, other = { ...created, id: otherId };
      const updated = { ...created, markdown: "revised", revision: Revision.make(created.revision + 1) };
      expect(await Effect.runPromise(repo.create(created))).toEqual(created);
      await Effect.runPromise(repo.create(other));
      expect(await Effect.runPromise(repo.get(document.id))).toEqual(created);
      expect(await Effect.runPromise(repo.save(updated, created.revision))).toEqual(updated);
      expect(await Effect.runPromise(repo.get(document.id))).toEqual(updated);
      expect(await Effect.runPromise(repo.get(other.id))).toEqual(other);
    });
    test("a cancelled write changes neither the document nor its save time", () => timed(Effect.gen(function*() {
      const repo = make(yield* Clock.Clock);
      yield* seed(repo, document);
      const listed = yield* repo.list();
      yield* TestClock.adjust("1 second");
      expect(yield* Effect.flip(repo.save(next("cancelled"), document.revision, Effect.fail("cancelled")))).toBe("cancelled");
      expect(yield* repo.get(document.id)).toEqual(document);
      expect(yield* repo.list()).toEqual(listed);
    })));
    test("a stale expected revision fails without overwriting the winning edit", async () => {
      const repo = make();
      const winner = { ...document, revision: Revision.make(document.revision + 1), markdown: "winner" };
      await Effect.runPromise(seed(repo, document));
      await Effect.runPromise(repo.save(winner, document.revision));
      expect((await Effect.runPromise(Effect.flip(repo.save({ ...winner, markdown: "late" }, document.revision))))._tag).toBe("RevisionConflict");
      expect(await Effect.runPromise(repo.get(document.id))).toEqual(winner);
    });
    test("when two writers save against one revision, exactly one wins", async () => {
      const [a, b] = openTwoTabs();
      await Effect.runPromise(seed(a, document));
      const results = await Promise.all([a, b].map((r, i) => Effect.runPromise(Effect.result(r.save(next(`writer ${i}`), document.revision)))));
      expect(results.filter(Result.isFailure).map(r => r.failure._tag)).toEqual(["RevisionConflict"]);
      expect(results.filter(Result.isSuccess).map(r => r.success)).toEqual([await Effect.runPromise(b.get(document.id))]);
    });
    test("a save cannot reuse or roll back a revision", async () => {
      const repo = make();
      await Effect.runPromise(seed(repo, document));
      for (const revision of [document.revision, Revision.make(document.revision - 1)]) {
        const next = { ...document, revision, markdown: "unversioned change" };
        expect((await Effect.runPromise(Effect.flip(repo.save(next, document.revision))))._tag).toBe("RevisionConflict");
      }
      expect(await Effect.runPromise(repo.get(document.id))).toEqual(document);
    });
    // SEC-2: a save that named the largest revision used to leave a document that no later save could follow.
    test("a save cannot skip a revision: it is refused like a stale one, and the next save still lands", async () => {
      const repo = make();
      await Effect.runPromise(seed(repo, document));
      for (const revision of [document.revision + 2, Number.MAX_SAFE_INTEGER]) {
        const jump = { ...document, revision: Revision.make(revision), markdown: "jumped" };
        expect((await Effect.runPromise(Effect.flip(repo.save(jump, document.revision))))._tag).toBe("RevisionConflict");
      }
      expect(await Effect.runPromise(repo.get(document.id))).toEqual(document);
      const following = next("the next save");
      expect(await Effect.runPromise(repo.save(following, document.revision))).toEqual(following);
    });
    test("get and save of a missing document fail without creating it", async () => {
      const repo = make();
      expect((await Effect.runPromise(Effect.flip(repo.get(document.id))))._tag).toBe("DocumentNotFound");
      expect((await Effect.runPromise(Effect.flip(repo.save(document, document.revision))))._tag).toBe("DocumentNotFound");
      expect((await Effect.runPromise(Effect.flip(repo.get(document.id))))._tag).toBe("DocumentNotFound");
    });
    test("duplicate create fails without replacing the original", async () => {
      const repo = make();
      await Effect.runPromise(seed(repo, document));
      expect((await Effect.runPromise(Effect.flip(repo.create({ ...document, revision: Revision.make(0), markdown: "collision" }))))._tag).toBe("DocumentAlreadyExists");
      expect(await Effect.runPromise(repo.get(document.id))).toEqual(document);
    });

    // Card 4: a co-editing history (opaque base64 here) is read and written with its text.
    const failure = <A, E extends { readonly _tag: string }>(operation: Effect.Effect<A, E>) => Effect.runPromise(Effect.flip(operation)).then(error => error._tag);
    test("a document has no history until one is saved with its text; the two are read back together", async () => {
      const repo = make();
      await Effect.runPromise(seed(repo, document));
      expect(await Effect.runPromise(repo.getEntry(document.id))).toEqual({ document, sync: null });
      const edited = next("with a history");
      expect(await Effect.runPromise(repo.saveEntry(edited, "AAAA", document.revision))).toEqual(edited);
      expect(await Effect.runPromise(repo.getEntry(document.id))).toEqual({ document: edited, sync: "AAAA" });
      expect(await Effect.runPromise(repo.get(document.id))).toEqual(edited);
    });
    test("a first history is added once, to the same text, keeping its revision and save time", () => timed(Effect.gen(function*() {
      const repo = make(yield* Clock.Clock);
      yield* TestClock.adjust("1 second");
      yield* seed(repo, document);
      yield* TestClock.adjust("1 second");
      expect(yield* Effect.flip(repo.saveEntry({ ...document, markdown: "other text" }, "AAAA", document.revision))).toMatchObject({ _tag: "RevisionConflict" });
      expect(yield* repo.saveEntry(document, "AAAA", document.revision)).toEqual(document);
      expect(yield* Effect.flip(repo.saveEntry(document, "BBBB", document.revision))).toMatchObject({ _tag: "RevisionConflict" });
      expect(yield* repo.getEntry(document.id)).toEqual({ document, sync: "AAAA" });
      expect((yield* repo.list()).map(({ savedAt }) => savedAt)).toEqual([1000]);
    })));
    test("when two writers add a first history at once, exactly one is kept", async () => {
      const [a, b] = openTwoTabs();
      await Effect.runPromise(seed(a, document));
      const results = await Promise.all([a, b].map((r, i) => Effect.runPromise(Effect.result(r.saveEntry(document, `AAA${i}`, document.revision)))));
      expect(results.filter(Result.isFailure).map(r => r.failure._tag)).toEqual(["RevisionConflict"]);
      const kept = results.findIndex(Result.isSuccess);
      expect(await Effect.runPromise(b.getEntry(document.id))).toEqual({ document, sync: `AAA${kept}` });
    });
    test("a history replaces another only over the revision it was read at, and only by advancing it", async () => {
      const repo = make();
      await Effect.runPromise(seed(repo, document));
      const first = next("first");
      await Effect.runPromise(repo.saveEntry(first, "AAAA", document.revision));
      expect(await failure(repo.saveEntry(next("late"), "BBBB", document.revision))).toBe("RevisionConflict");
      for (const revision of [first.revision, Revision.make(first.revision - 1)]) {
        expect(await failure(repo.saveEntry({ ...first, revision }, "CCCC", first.revision))).toBe("RevisionConflict");
      }
      expect(await Effect.runPromise(repo.getEntry(document.id))).toEqual({ document: first, sync: "AAAA" });
      const second = next("first", first);
      expect(await Effect.runPromise(repo.saveEntry(second, "DDDD", first.revision))).toEqual(second);
      expect(await Effect.runPromise(repo.getEntry(document.id))).toEqual({ document: second, sync: "DDDD" });
    });
    test("a history cannot skip a revision either, before or after the first history", async () => {
      const repo = make();
      await Effect.runPromise(seed(repo, document));
      const jumps = async (sync: string) => {
        for (const revision of [document.revision + 2, Number.MAX_SAFE_INTEGER]) {
          expect(await failure(repo.saveEntry({ ...document, revision: Revision.make(revision) }, sync, document.revision))).toBe("RevisionConflict");
        }
      };
      await jumps("AAAA");
      expect(await Effect.runPromise(repo.saveEntry(document, "BBBB", document.revision))).toEqual(document);
      await jumps("CCCC");
      expect(await Effect.runPromise(repo.getEntry(document.id))).toEqual({ document, sync: "BBBB" });
      const following = next("the next save");
      expect(await Effect.runPromise(repo.saveEntry(following, "DDDD", document.revision))).toEqual(following);
    });
    test("reading or writing the history of a missing document fails without creating it", async () => {
      const repo = make();
      expect(await failure(repo.getEntry(document.id))).toBe("DocumentNotFound");
      expect(await failure(repo.saveEntry(next("new"), "AAAA", document.revision))).toBe("DocumentNotFound");
      expect(await failure(repo.saveEntry(document, "AAAA", document.revision))).toBe("DocumentNotFound");
      expect(await failure(repo.get(document.id))).toBe("DocumentNotFound");
    });
  });
}

// Stores more than one browser writes to. Browser storage keeps its own rule, since its editor saves through syncStorage.
export function sharedHistoryContract(name: string, make: () => Repository) {
  test(`${name}: text alone never replaces a document that has a history`, async () => {
    const repo = make(), edited = { ...document, markdown: "with a history", revision: Revision.make(document.revision + 1) };
    await Effect.runPromise(seed(repo, document));
    await Effect.runPromise(repo.saveEntry(edited, "AAAA", document.revision));
    const plain = { ...edited, markdown: "text only", revision: Revision.make(edited.revision + 1) };
    expect((await Effect.runPromise(Effect.flip(repo.save(plain, edited.revision))))._tag).toBe("RevisionConflict");
    expect(await Effect.runPromise(repo.getEntry(document.id))).toEqual({ document: edited, sync: "AAAA" });
  });
}

// SEC-2: stores other browsers write to take a new document only at revision 0. A browser's own stores take any
// revision, since only that browser writes them, as when a page copies a document it already holds into memory.
export function sharedCreateContract(name: string, make: () => Repository) {
  test(`${name}: a new document starts at revision 0; any other is refused like a stale save, and nothing is stored`, async () => {
    const repo = make();
    for (const created of [{ ...document, revision: Revision.make(1) }, { ...document, markdown: "", revision: Revision.make(Number.MAX_SAFE_INTEGER) }]) {
      expect((await Effect.runPromise(Effect.flip(repo.create(created))))._tag).toBe("RevisionConflict");
    }
    expect(await Effect.runPromise(repo.list())).toEqual([]);
    const created = { ...document, revision: Revision.make(0) };
    expect(await Effect.runPromise(repo.create(created))).toEqual(created);
  });
}
