import { Schema } from "effect";
import { MAX_MARKDOWN_LENGTH } from "../../../domain/limits";
import { Document, DocumentId, Revision } from "../../../domain/model";

export const StoredDocument = Schema.Struct({ ...Document.fields, markdown: Schema.String.check(
  Schema.isMaxLength(MAX_MARKDOWN_LENGTH), Schema.makeFilter(text => text.isWellFormed() && !text.includes("\0")),
) });
export const SaveDocument = Schema.Struct({ document: StoredDocument, expectedRevision: Revision });
export const Summaries = Schema.Array(Schema.Struct({ id: DocumentId, title: Schema.NullOr(Schema.String),
  opening: Schema.String, savedAt: Schema.NullOr(Schema.Number) }));
export const documentStatus = { InvalidRequest: 400, DocumentNotFound: 404, DocumentAlreadyExists: 409, RevisionConflict: 409, RepositoryError: 503 } as const;
export const DocumentFailure = Schema.Struct({ error: Schema.Struct({ _tag: Schema.Literals([
  "InvalidRequest", "DocumentNotFound", "DocumentAlreadyExists", "RevisionConflict", "RepositoryError",
]) }) });
