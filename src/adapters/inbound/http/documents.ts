import { Effect, Schema } from "effect";
import { DocumentRepository } from "../../../application/ports/document-repository";
import { InvalidRequest, RepositoryError, RevisionConflict } from "../../../domain/errors";
import { DocumentId } from "../../../domain/model";
import { readBody } from "./body";
import { documentStatus, SaveDocument, StoredDocument } from "./document-contract";

type Address = { params: Promise<{ documentId: string }> };
type Failure = { _tag: keyof typeof documentStatus };
const invalid = () => new InvalidRequest({ field: "body" });
const body = (request: Request) => Effect.tryPromise({ try: () => readBody(request), catch: invalid });
const idAt = ({ params }: Address) => Effect.promise(() => params).pipe(
  Effect.flatMap(({ documentId }) => Schema.decodeUnknownEffect(DocumentId)(documentId)),
  Effect.mapError(() => new InvalidRequest({ field: "documentId" })),
);
const json = (value: unknown, status: number) => Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
const failure = ({ _tag }: Failure) => json({ error: { _tag } }, documentStatus[_tag]);

export function makeDocumentHandlers(source: Effect.Effect<typeof DocumentRepository.Service, RepositoryError>) {
  const respond = async <A>(request: Request, operation: Effect.Effect<A, Failure, DocumentRepository>, status = 200) => {
    try {
      return await Effect.runPromise(operation.pipe(Effect.provideServiceEffect(DocumentRepository, source),
        Effect.match({ onSuccess: value => json(value, status), onFailure: failure })), { signal: request.signal });
    } catch { return failure(new RepositoryError()); }
  };
  return {
    list: (request: Request) => respond(request, Effect.flatMap(DocumentRepository, repo => repo.list())),
    // `?history` asks for the text with its co-editing history, read together.
    get: (request: Request, address: Address) => respond(request, Effect.gen(function*() {
      const repository = yield* DocumentRepository, id = yield* idAt(address);
      if (!new URL(request.url).searchParams.has("history")) return yield* repository.get(id);
      const { document, sync } = yield* repository.getEntry(id);
      return { ...document, sync };
    })),
    create: (request: Request) => respond(request, Effect.gen(function*() {
      const document = yield* Schema.decodeUnknownEffect(StoredDocument)(yield* body(request)).pipe(Effect.mapError(invalid));
      // Every new document starts at revision 0, so no request can create one that no save can follow.
      if (document.revision !== 0) return yield* Effect.fail(new RevisionConflict());
      return yield* (yield* DocumentRepository).create(document);
    }), 201),
    save: (request: Request, address: Address) => respond(request, Effect.gen(function*() {
      const id = yield* idAt(address);
      const { document, expectedRevision, sync } = yield* Schema.decodeUnknownEffect(SaveDocument)(yield* body(request)).pipe(Effect.mapError(invalid));
      if (document.id !== id) return yield* Effect.fail(new InvalidRequest({ field: "documentId" }));
      const repository = yield* DocumentRepository;
      return yield* (sync === undefined ? repository.save(document, expectedRevision) : repository.saveEntry(document, sync, expectedRevision));
    })),
  };
}
