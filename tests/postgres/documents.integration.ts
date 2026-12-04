import { Effect } from "effect";
import postgres from "postgres";
import { afterEach, beforeEach, expect, test } from "vitest";
import { initializeDocuments, makePostgresRepository } from "../../src/adapters/outbound/document/postgres";
import { documentRepositoryContract, sharedCreateContract, sharedHistoryContract } from "../contract/document-repository";
import { document } from "../fixtures/eng-2";

let sql: postgres.Sql;
beforeEach(async () => {
  if (!process.env.DATABASE_URL) throw new Error("test:postgres requires DATABASE_URL");
  try {
    // One connection's temporary schema: never clear or even search the app's table.
    const url = new URL(process.env.DATABASE_URL);
    url.searchParams.delete("options");
    url.searchParams.set("search_path", "pg_temp");
    sql = postgres(url.toString(), { max: 1, connect_timeout: 5, onnotice: () => {} });
    await Effect.runPromise(initializeDocuments(sql));
  } catch { throw new Error("Could not initialize the temporary document store"); }
});
afterEach(async () => { await sql?.end({ timeout: 1 }); });
const open = () => makePostgresRepository(sql);
documentRepositoryContract("PostgreSQL", open, () => [open(), open()]);
sharedHistoryContract("PostgreSQL", open);
sharedCreateContract("PostgreSQL", open);

test("a table from before co-editing gains the history column on start and keeps every row", async () => {
  // A table of the shape ENG-7 created, in this connection's own temporary schema.
  await sql`DROP TABLE documents`;
  await sql`CREATE TABLE documents (
    id uuid PRIMARY KEY, markdown text NOT NULL, revision bigint NOT NULL CHECK (revision >= 0),
    title text, opening text NOT NULL, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL
  )`;
  const saved = new Date(1000);
  await sql`INSERT INTO documents VALUES (${document.id}, ${document.markdown}, ${document.revision}, 'Notes', '', ${saved}, ${saved})`;
  for (let start = 0; start < 2; start++) await Effect.runPromise(initializeDocuments(sql));
  const repository = open();
  expect(await Effect.runPromise(repository.getEntry(document.id))).toEqual({ document, sync: null });
  expect(await Effect.runPromise(repository.list())).toEqual([{ id: document.id, title: "Notes", opening: "", savedAt: 1000 }]);
  expect(await Effect.runPromise(repository.saveEntry(document, "AAAA", document.revision))).toEqual(document);
  expect(await Effect.runPromise(repository.getEntry(document.id))).toEqual({ document, sync: "AAAA" });
});
