import { Clock, Effect, Result } from "effect";
import { TestClock } from "effect/testing";
import { describe, expect, test } from "vitest";
import type { DocumentRepository } from "../../src/application/ports/document-repository";
import { DocumentId, Revision } from "../../src/domain/model";
import { documentOpening } from "../../src/domain/title";
import { document, otherId } from "../fixtures/eng-2";

type Repository = typeof DocumentRepository.Service;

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
      yield* repo.create(document);
      expect(yield* repo.list()).toEqual([{ id: document.id, title: "📝 Notes", opening: "Deadlines are very important.", savedAt: 1000 }]);
    })));

    test("several documents list newest save first, and a save moves its document to the front", () => timed(Effect.gen(function*() {
      const repo = make(yield* Clock.Clock);
      for (const each of [document, { ...document, id: otherId }, third]) {
        yield* TestClock.adjust("1 second");
        yield* repo.create(each);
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
      yield* repo.create(document);
      yield* repo.save(renamed, document.revision);
      expect((yield* repo.list()).map(({ title, opening }) => [title, opening])).toEqual([["Field notes", "Deadlines are very important."]]);
      yield* repo.save(untitled, renamed.revision);
      expect((yield* repo.list()).map(({ title, opening }) => [title, opening])).toEqual([[null, "Deadlines first."]]);
    })));

    test("each document lists with its first words after the title, bounded, and an empty one with neither title nor words", () => timed(Effect.gen(function*() {
      const repo = make(yield* Clock.Clock);
      const long = { ...third, markdown: `# Long\n\n${"Seed swap notes ".repeat(40)}` };
      const empty = { ...document, id: otherId, markdown: "" };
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
      yield* here.create(third);
      expect(yield* here.list()).toEqual([{ id: third.id, title: null, opening: "Notes without a heading.", savedAt: 1000 }]);
      yield* TestClock.adjust("1 second");
      yield* there.create(document);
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
      const other = { ...document, id: otherId };
      const updated = { ...document, markdown: "revised", revision: Revision.make(document.revision + 1) };
      expect(await Effect.runPromise(repo.create(document))).toEqual(document);
      await Effect.runPromise(repo.create(other));
      expect(await Effect.runPromise(repo.get(document.id))).toEqual(document);
      expect(await Effect.runPromise(repo.save(updated, document.revision))).toEqual(updated);
      expect(await Effect.runPromise(repo.get(document.id))).toEqual(updated);
      expect(await Effect.runPromise(repo.get(other.id))).toEqual(other);
    });
    test("a cancelled write changes neither the document nor its save time", () => timed(Effect.gen(function*() {
      const repo = make(yield* Clock.Clock);
      yield* repo.create(document);
      const listed = yield* repo.list();
      yield* TestClock.adjust("1 second");
      expect(yield* Effect.flip(repo.save(next("cancelled"), document.revision, Effect.fail("cancelled")))).toBe("cancelled");
      expect(yield* repo.get(document.id)).toEqual(document);
      expect(yield* repo.list()).toEqual(listed);
    })));
    test("a stale expected revision fails without overwriting the winning edit", async () => {
      const repo = make();
      const winner = { ...document, revision: Revision.make(document.revision + 1), markdown: "winner" };
      await Effect.runPromise(repo.create(document));
      await Effect.runPromise(repo.save(winner, document.revision));
      expect((await Effect.runPromise(Effect.flip(repo.save({ ...winner, markdown: "late" }, document.revision))))._tag).toBe("RevisionConflict");
      expect(await Effect.runPromise(repo.get(document.id))).toEqual(winner);
    });
    test("when two writers save against one revision, exactly one wins", async () => {
      const [a, b] = openTwoTabs();
      await Effect.runPromise(a.create(document));
      const results = await Promise.all([a, b].map((r, i) => Effect.runPromise(Effect.result(r.save(next(`writer ${i}`), document.revision)))));
      expect(results.filter(Result.isFailure).map(r => r.failure._tag)).toEqual(["RevisionConflict"]);
      expect(results.filter(Result.isSuccess).map(r => r.success)).toEqual([await Effect.runPromise(b.get(document.id))]);
    });
    test("a save cannot reuse or roll back a revision", async () => {
      const repo = make();
      await Effect.runPromise(repo.create(document));
      for (const revision of [document.revision, Revision.make(document.revision - 1)]) {
        const next = { ...document, revision, markdown: "unversioned change" };
        expect((await Effect.runPromise(Effect.flip(repo.save(next, document.revision))))._tag).toBe("RevisionConflict");
      }
      expect(await Effect.runPromise(repo.get(document.id))).toEqual(document);
    });
    test("get and save of a missing document fail without creating it", async () => {
      const repo = make();
      expect((await Effect.runPromise(Effect.flip(repo.get(document.id))))._tag).toBe("DocumentNotFound");
      expect((await Effect.runPromise(Effect.flip(repo.save(document, document.revision))))._tag).toBe("DocumentNotFound");
      expect((await Effect.runPromise(Effect.flip(repo.get(document.id))))._tag).toBe("DocumentNotFound");
    });
    test("duplicate create fails without replacing the original", async () => {
      const repo = make();
      await Effect.runPromise(repo.create(document));
      expect((await Effect.runPromise(Effect.flip(repo.create({ ...document, markdown: "collision" }))))._tag).toBe("DocumentAlreadyExists");
      expect(await Effect.runPromise(repo.get(document.id))).toEqual(document);
    });
  });
}
