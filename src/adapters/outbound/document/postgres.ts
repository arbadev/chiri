import { Clock, Effect, Schema } from "effect";
import postgres from "postgres";
import type { DocumentRepository } from "../../../application/ports/document-repository";
import { DocumentAlreadyExists, DocumentNotFound, RepositoryError, RevisionConflict } from "../../../domain/errors";
import { Document, type DocumentId } from "../../../domain/model";
import { documentOpening, documentTitle } from "../../../domain/title";

const query = <A>(run: () => PromiseLike<A>) => Effect.tryPromise({ try: run, catch: () => new RepositoryError() });
const decodeDocument = (row: unknown) => Schema.decodeUnknownEffect(Document)(row).pipe(Effect.mapError(() => new RepositoryError()));
type Outcome = { saved: boolean; present: boolean }[];
const settle = ([outcome]: Outcome) => outcome?.saved ? Effect.void : Effect.fail(outcome?.present ? new RevisionConflict() : new DocumentNotFound());

export function initializeDocuments(sql: postgres.Sql) {
  return query(() => sql`CREATE TABLE IF NOT EXISTS documents (
    id uuid PRIMARY KEY, markdown text NOT NULL, revision bigint NOT NULL CHECK (revision >= 0),
    title text, opening text NOT NULL, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL
  )`).pipe(
    // A table from before co-editing gains the history column; a nullable column without a default rewrites no row.
    Effect.andThen(query(() => sql`ALTER TABLE documents ADD COLUMN IF NOT EXISTS sync text`)),
  );
}

export function makePostgresRepository(sql: postgres.Sql): typeof DocumentRepository.Service {
  return {
    get: id => Effect.gen(function*() {
      const [row] = yield* query(() => sql`SELECT id, markdown, revision::float8 AS revision FROM documents WHERE id = ${id}`);
      if (!row) return yield* Effect.fail(new DocumentNotFound());
      return yield* decodeDocument(row);
    }),
    getEntry: id => Effect.gen(function*() {
      const [row] = yield* query(() => sql<{ sync: string | null }[]>`SELECT id, markdown, revision::float8 AS revision, sync FROM documents WHERE id = ${id}`);
      if (!row) return yield* Effect.fail(new DocumentNotFound());
      return { document: yield* decodeDocument(row), sync: row.sync };
    }),
    create: document => Effect.gen(function*() {
      const now = new Date(yield* Clock.currentTimeMillis), { id, markdown, revision } = document;
      if (revision !== 0) return yield* Effect.fail(new RevisionConflict());
      const rows = yield* query(() => sql`INSERT INTO documents (id, markdown, revision, title, opening, created_at, updated_at)
        VALUES (${id}, ${markdown}, ${revision}, ${documentTitle(markdown)}, ${documentOpening(markdown)}, ${now}, ${now})
        ON CONFLICT (id) DO NOTHING RETURNING id`);
      if (!rows.length) return yield* Effect.fail(new DocumentAlreadyExists());
      return document;
    }),
    save: (document, expected, beforeWrite = Effect.void) => Effect.gen(function*() {
      const now = new Date(yield* Clock.currentTimeMillis), { id, markdown, revision } = document;
      yield* beforeWrite;
      // PostgreSQL rechecks the guarded UPDATE after a competing writer commits. The same statement distinguishes a missing id.
      // Text alone never replaces a document that has a history: the stored history would no longer match it.
      yield* settle(yield* query(() => sql<Outcome>`WITH changed AS (
        UPDATE documents SET markdown = ${markdown}, revision = ${revision}, title = ${documentTitle(markdown)},
          opening = ${documentOpening(markdown)}, updated_at = ${now}
        WHERE id = ${id} AND revision = ${expected} AND revision + 1 = ${revision} AND sync IS NULL RETURNING id
      ) SELECT EXISTS (SELECT FROM changed) AS saved, EXISTS (SELECT FROM documents WHERE id = ${id}) AS present`));
      return document;
    }),
    saveEntry: (document, sync, expected) => Effect.gen(function*() {
      const now = new Date(yield* Clock.currentTimeMillis), { id, markdown, revision } = document;
      // One guarded statement: the next revision replaces text and history together; the same revision only adds a first
      // history to the same text and keeps its save time.
      yield* settle(yield* query(() => sql<Outcome>`WITH changed AS (
        UPDATE documents SET markdown = ${markdown}, revision = ${revision}, sync = ${sync}, title = ${documentTitle(markdown)},
          opening = ${documentOpening(markdown)}, updated_at = CASE WHEN revision < ${revision} THEN ${now} ELSE updated_at END
        WHERE id = ${id} AND revision = ${expected}
          AND (revision + 1 = ${revision} OR (revision = ${revision} AND sync IS NULL AND markdown = ${markdown})) RETURNING id
      ) SELECT EXISTS (SELECT FROM changed) AS saved, EXISTS (SELECT FROM documents WHERE id = ${id}) AS present`));
      return document;
    }),
    list: () => query(() => sql<{ id: DocumentId; title: string | null; opening: string; updated_at: Date }[]>`
      SELECT id, title, opening, updated_at FROM documents ORDER BY updated_at DESC, id`).pipe(
      Effect.map(rows => rows.map(({ id, title, opening, updated_at }) => ({ id, title, opening, savedAt: updated_at.getTime() }))),
    ),
  };
}

export function connectDocuments(url: string) {
  return Effect.gen(function*() {
    const sql = yield* Effect.try({ try: () => postgres(url, { max: 5, connect_timeout: 5, onnotice: () => {} }), catch: () => new RepositoryError() });
    yield* initializeDocuments(sql).pipe(Effect.onError(() => Effect.promise(() => sql.end({ timeout: 0 }))));
    return makePostgresRepository(sql);
  });
}
