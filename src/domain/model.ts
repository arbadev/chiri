import { Schema } from "effect";
import { MAX_INSTRUCTION_LENGTH, MAX_MARKDOWN_LENGTH, MIN_INSTRUCTION_LENGTH } from "./limits";

export const DocumentId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("DocumentId"));
export type DocumentId = typeof DocumentId.Type;

const Offset = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const Revision = Offset.pipe(Schema.brand("Revision"));
export type Revision = typeof Revision.Type;

export const SuggestionId = Schema.NonEmptyString.pipe(Schema.brand("SuggestionId"));
export type SuggestionId = typeof SuggestionId.Type;

export const Document = Schema.Struct({ id: DocumentId, revision: Revision, markdown: Schema.String });
export type Document = typeof Document.Type;

export const TextRange = Schema.Struct({ from: Offset, to: Offset }).check(
  Schema.makeFilter(({ from, to }) => from < to || "The target must be non-empty."),
);
export type TextRange = typeof TextRange.Type;

export const Instruction = Schema.String.check(Schema.isBetweenLength(MIN_INSTRUCTION_LENGTH, MAX_INSTRUCTION_LENGTH));
export const Turn = Schema.Struct({ instruction: Instruction, replacement: Schema.String.check(Schema.isMaxLength(MAX_MARKDOWN_LENGTH)) });
export type Turn = typeof Turn.Type;

export const Suggestion = Schema.Struct({
  id: SuggestionId,
  documentId: DocumentId,
  baseRevision: Revision,
  target: TextRange,
  original: Schema.String,
  replacement: Schema.String,
  rationale: Schema.String,
  instruction: Schema.String,
  history: Schema.Array(Turn),
}).check(Schema.makeFilter(({ target, original }) =>
  target.to - target.from === original.length || "The target must cover the original text.",
));
export type Suggestion = typeof Suggestion.Type;
