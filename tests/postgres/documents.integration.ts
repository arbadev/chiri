import { Effect } from "effect";
import postgres from "postgres";
import { afterEach, beforeEach } from "vitest";
import { initializeDocuments, makePostgresRepository } from "../../src/adapters/outbound/document/postgres";
import { documentRepositoryContract } from "../contract/document-repository";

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
