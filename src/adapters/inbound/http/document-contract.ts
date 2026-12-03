import { Schema } from "effect";
import { MAX_MARKDOWN_LENGTH } from "../../../domain/limits";
import { Document, DocumentId, Revision } from "../../../domain/model";

export const StoredDocument = Schema.Struct({ ...Document.fields, markdown: Schema.String.check(
  Schema.isMaxLength(MAX_MARKDOWN_LENGTH), Schema.makeFilter(text => text.isWellFormed() && !text.includes("\0")),
) });
// A co-editing history, opaque here: base64 of at most the 2 MiB a relay room holds, so a save with the longest
// Markdown still fits the 4 MiB body.
const historyBytes = 2 * 1024 * 1024;
export const SyncRecord = Schema.NonEmptyString.check(Schema.isMaxLength(4 * Math.ceil(historyBytes / 3)), Schema.isBase64(),
  Schema.makeFilter(s => s.length * 3 / 4 - (s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0) <= historyBytes));
export const StoredEntry = Schema.Struct({ ...StoredDocument.fields, sync: Schema.NullOr(SyncRecord) });
// With `sync`, the text and its history are written together (DocumentRepository.saveEntry).
export const SaveDocument = Schema.Struct({ document: StoredDocument, expectedRevision: Revision, sync: Schema.optionalKey(SyncRecord) });
export const Summaries = Schema.Array(Schema.Struct({ id: DocumentId, title: Schema.NullOr(Schema.String),
  opening: Schema.String, savedAt: Schema.NullOr(Schema.Number) }));
export const documentStatus = { InvalidRequest: 400, DocumentNotFound: 404, DocumentAlreadyExists: 409, RevisionConflict: 409, RepositoryError: 503 } as const;
export const DocumentFailure = Schema.Struct({ error: Schema.Struct({ _tag: Schema.Literals([
  "InvalidRequest", "DocumentNotFound", "DocumentAlreadyExists", "RevisionConflict", "RepositoryError",
]) }) });
