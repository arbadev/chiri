import { randomUUID } from "node:crypto";
import { Effect, Result } from "effect";
import postgres from "postgres";
import { expect, test } from "vitest";
import { initializeDocuments, makePostgresRepository } from "../../src/adapters/outbound/document/postgres";
import { DocumentId, Revision } from "../../src/domain/model";
import { raceDatabaseUrl } from "./location";

// Temporary tables are session-private. This separate proof creates one fresh document in an explicitly disposable database.
test("two independent database sessions racing the same revision produce one winner", async () => {
  const url = raceDatabaseUrl(process.env.DATABASE_URL);
  const clients = [0, 1].map(() => postgres(url, { max: 1, connect_timeout: 5, onnotice: () => {} }));
  try {
    await Effect.runPromise(initializeDocuments(clients[0]!));
    const writers = clients.map(makePostgresRepository);
    const initial = { id: DocumentId.make(randomUUID()), markdown: "race", revision: Revision.make(0) };
    await Effect.runPromise(writers[0]!.create(initial));
    // Both connections must be established and have seen revision 0 before either starts its save.
    await Promise.all(writers.map(async repo => expect(await Effect.runPromise(repo.get(initial.id))).toEqual(initial)));
    const outcomes = await Promise.all(writers.map((repo, i) => Effect.runPromise(Effect.result(repo.save(
      { ...initial, markdown: `writer ${i}`, revision: Revision.make(1) }, initial.revision,
    )))));
    expect(outcomes.filter(Result.isFailure).map(r => r.failure._tag)).toEqual(["RevisionConflict"]);
    expect(outcomes.filter(Result.isSuccess).map(r => r.success)).toEqual([await Effect.runPromise(writers[1]!.get(initial.id))]);
  } finally { await Promise.all(clients.map(client => client.end({ timeout: 1 }))); }
});

test("two independent sessions adding a first history, then writing over it, each produce one winner", async () => {
  const url = raceDatabaseUrl(process.env.DATABASE_URL);
  const clients = [0, 1].map(() => postgres(url, { max: 1, connect_timeout: 5, onnotice: () => {} }));
  try {
    await Effect.runPromise(initializeDocuments(clients[0]!));
    const writers = clients.map(makePostgresRepository);
    const initial = { id: DocumentId.make(randomUUID()), markdown: "race", revision: Revision.make(0) };
    await Effect.runPromise(writers[0]!.create(initial));
    await Promise.all(writers.map(async repo => expect(await Effect.runPromise(repo.getEntry(initial.id))).toEqual({ document: initial, sync: null })));
    const race = async (save: (repo: typeof writers[number], i: number) => Effect.Effect<unknown, { readonly _tag: string }>) => {
      const outcomes = await Promise.all(writers.map((repo, i) => Effect.runPromise(Effect.result(save(repo, i)))));
      expect(outcomes.filter(Result.isFailure).map(r => r.failure._tag)).toEqual(["RevisionConflict"]);
      return outcomes.findIndex(Result.isSuccess);
    };
    const seeded = await race((repo, i) => repo.saveEntry(initial, `AAA${i}`, initial.revision));
    expect(await Effect.runPromise(writers[1]!.getEntry(initial.id))).toEqual({ document: initial, sync: `AAA${seeded}` });
    const next = { ...initial, revision: Revision.make(1) };
    const wrote = await race((repo, i) => repo.saveEntry({ ...next, markdown: `writer ${i}` }, `BBB${i}`, initial.revision));
    expect(await Effect.runPromise(writers[0]!.getEntry(initial.id))).toEqual({ document: { ...next, markdown: `writer ${wrote}` }, sync: `BBB${wrote}` });
  } finally { await Promise.all(clients.map(client => client.end({ timeout: 1 }))); }
});
