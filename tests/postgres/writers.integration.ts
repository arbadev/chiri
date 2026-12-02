import { randomUUID } from "node:crypto";
import { Effect, Result } from "effect";
import postgres from "postgres";
import { expect, test } from "vitest";
import { initializeDocuments, makePostgresRepository } from "../../src/adapters/outbound/document/postgres";
import { DocumentId, Revision } from "../../src/domain/model";

// Temporary tables are session-private. This separate proof creates one fresh document in an explicitly disposable database.
test("two independent database sessions racing the same revision produce one winner", async () => {
  const url = process.env.DATABASE_URL;
  if (!url || !URL.canParse(url) || new URL(url).pathname !== "/chiri_race_test") throw new Error("Point DATABASE_URL at a disposable database named chiri_race_test");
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
