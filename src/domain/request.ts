import { Effect, Schema, SchemaIssue } from "effect";
import { InvalidRequest } from "./errors";
import { MAX_HISTORY_TURNS, MAX_INSTRUCTION_LENGTH, MAX_MARKDOWN_LENGTH, MAX_TARGET_LENGTH, MIN_INSTRUCTION_LENGTH } from "./limits";
import { DocumentId, Revision, TextRange, Turn } from "./model";

export const SuggestionRequest = Schema.Struct({
  documentId: DocumentId,
  baseRevision: Revision,
  markdown: Schema.String.check(Schema.isMaxLength(MAX_MARKDOWN_LENGTH)),
  target: TextRange,
  instruction: Schema.String.check(Schema.isBetweenLength(MIN_INSTRUCTION_LENGTH, MAX_INSTRUCTION_LENGTH)),
  history: Schema.Array(Turn).check(Schema.isMaxLength(MAX_HISTORY_TURNS)),
}).check(Schema.makeFilter(({ markdown, target: { from, to } }) =>
  to <= markdown.length && to - from <= MAX_TARGET_LENGTH ||
  { path: ["target"], issue: "The target is outside the document or too long." },
));
export type SuggestionRequest = typeof SuggestionRequest.Type;

// Only the schema field may cross the boundary, never a formatter's copy of the rejected input.
const formatPath = SchemaIssue.makeFormatterStandardSchemaV1({ leafHook: () => "invalid", checkHook: () => "invalid" });
export function decodeSuggestionRequest(input: unknown) {
  return Schema.decodeUnknownEffect(SuggestionRequest)(input).pipe(Effect.mapError((error) => {
    const field = formatPath(error.issue).issues[0]?.path?.[0];
    return new InvalidRequest({ field: Schema.is(InvalidRequest.fields.field)(field) ? field : "body" });
  }));
}
