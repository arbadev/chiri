import { Effect, Option, Schema } from "effect";
import type { DocumentRepository } from "../../../application/ports/document-repository";
import { DocumentAlreadyExists, DocumentNotFound, RepositoryError, RevisionConflict } from "../../../domain/errors";
import type { DocumentId } from "../../../domain/model";
import { DocumentFailure, documentStatus, StoredDocument, Summaries } from "../../inbound/http/document-contract";

const unavailable = () => new RepositoryError();
const responseFailure = Schema.decodeUnknownOption(DocumentFailure);
const address = (id: DocumentId) => `/api/documents/${encodeURIComponent(id)}`;
const missing = (tag: string) => tag === "DocumentNotFound" ? new DocumentNotFound() : unavailable();

export function makeHttpRepository(send: typeof fetch = (...args) => fetch(...args)): typeof DocumentRepository.Service {
  function request<E>(url: string, method: string, body: unknown, failure: (tag: string) => E) {
    return Effect.gen(function*() {
      const response = yield* Effect.tryPromise({ try: signal => send(url, { method, signal, cache: "no-store", ...(body !== undefined && {
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      }) }), catch: unavailable });
      const json: unknown = yield* Effect.tryPromise({ try: () => response.json(), catch: unavailable });
      if (response.ok) return json;
      // A proxy's 404 (or an unreadable response) is not evidence that a document is missing.
      const error = Option.getOrNull(responseFailure(json))?.error._tag;
      return yield* Effect.fail(error && documentStatus[error] === response.status ? failure(error) : unavailable());
    });
  }
  const documentAt = (id: DocumentId) => (json: unknown) => Schema.decodeUnknownEffect(StoredDocument)(json).pipe(
    Effect.mapError(unavailable), Effect.filterOrFail(doc => doc.id.toLowerCase() === id.toLowerCase(), unavailable),
  );
  return {
    list: () => request("/api/documents", "GET", undefined, unavailable).pipe(
      Effect.flatMap(json => Schema.decodeUnknownEffect(Summaries)(json).pipe(Effect.mapError(unavailable))),
    ),
    get: id => request(address(id), "GET", undefined, missing).pipe(Effect.flatMap(documentAt(id))),
    create: document => request("/api/documents", "POST", document, tag => tag === "DocumentAlreadyExists" ? new DocumentAlreadyExists() : unavailable())
      .pipe(Effect.flatMap(documentAt(document.id))),
    save: (document, expectedRevision, beforeWrite = Effect.void) => Effect.andThen(beforeWrite,
      request(address(document.id), "PUT", { document, expectedRevision }, tag => tag === "RevisionConflict" ? new RevisionConflict() : missing(tag))
        .pipe(Effect.flatMap(documentAt(document.id)))),
  };
}
