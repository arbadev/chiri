import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import type { DocumentRepository } from "../../src/application/ports/document-repository";
import { Revision } from "../../src/domain/model";
import { document, otherId } from "../fixtures/eng-2";

export function documentRepositoryContract(name: string, make: () => typeof DocumentRepository.Service) {
  describe(`${name}: DocumentRepository`, () => {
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
    test("a stale expected revision fails without overwriting the winning edit", async () => {
      const repo = make();
      const winner = { ...document, revision: Revision.make(document.revision + 1), markdown: "winner" };
      await Effect.runPromise(repo.create(document));
      await Effect.runPromise(repo.save(winner, document.revision));
      expect((await Effect.runPromise(Effect.flip(repo.save({ ...winner, markdown: "late" }, document.revision))))._tag).toBe("RevisionConflict");
      expect(await Effect.runPromise(repo.get(document.id))).toEqual(winner);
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
