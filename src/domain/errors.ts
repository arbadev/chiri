import { Schema } from "effect";

export class InvalidRequest extends Schema.TaggedError<InvalidRequest>()("InvalidRequest", {
  field: Schema.Literals(["body", "documentId", "baseRevision", "markdown", "target", "focus", "instruction", "history", "model"]),
}) {
  override get message() { return `Invalid ${this.field}.`; }
}

export class NoChangeSuggested extends Schema.TaggedError<NoChangeSuggested>()("NoChangeSuggested", {
  rationale: Schema.String,
}) {
  override get message() { return "No change suggested."; }
}

export class GeneratorRefused extends Schema.TaggedError<GeneratorRefused>()("GeneratorRefused", {}) {
  override readonly message = "The model declined this request.";
}
export class GeneratorRateLimited extends Schema.TaggedError<GeneratorRateLimited>()("GeneratorRateLimited", {}) {
  override readonly message = "The model is rate limited.";
}
export class GeneratorUnavailable extends Schema.TaggedError<GeneratorUnavailable>()("GeneratorUnavailable", {}) {
  override readonly message = "The model is unavailable.";
}
export class InvalidGeneratorOutput extends Schema.TaggedError<InvalidGeneratorOutput>()("InvalidGeneratorOutput", {}) {
  override readonly message = "The model returned an unreadable suggestion.";
}
export class GeneratorMisconfigured extends Schema.TaggedError<GeneratorMisconfigured>()("GeneratorMisconfigured", {}) {
  override readonly message = "Check the suggestion provider, model and credentials.";
}
export type SuggestionGeneratorError = GeneratorRefused | GeneratorRateLimited | GeneratorUnavailable
  | InvalidGeneratorOutput | GeneratorMisconfigured;
export type SuggestionRequestError = InvalidRequest | NoChangeSuggested | SuggestionGeneratorError;

export class DocumentMismatch extends Schema.TaggedError<DocumentMismatch>()("DocumentMismatch", {}) {
  override readonly message = "This suggestion belongs to another document.";
}
export class StaleSuggestion extends Schema.TaggedError<StaleSuggestion>()("StaleSuggestion", {}) {
  override readonly message = "This suggestion no longer matches the document.";
}
export class RevisionConflict extends Schema.TaggedError<RevisionConflict>()("RevisionConflict", {}) {
  override readonly message = "A newer revision has already been saved.";
}
export class DocumentNotFound extends Schema.TaggedError<DocumentNotFound>()("DocumentNotFound", {}) {
  override readonly message = "Document not found.";
}
export class DocumentAlreadyExists extends Schema.TaggedError<DocumentAlreadyExists>()("DocumentAlreadyExists", {}) {
  override readonly message = "Document already exists.";
}
export class RepositoryError extends Schema.TaggedError<RepositoryError>()("RepositoryError", {}) {
  override readonly message = "Document storage is unavailable.";
}
