import { Effect, Schema, SchemaIssue } from "effect";
import { InvalidRequest } from "./errors";
import { MAX_HISTORY_TURNS, MAX_MARKDOWN_LENGTH, MAX_TARGET_LENGTH } from "./limits";
import { coversEmptyLine, DocumentId, Instruction, ModelId, Revision, TextRange, Turn } from "./model";

export const SuggestionRequest = Schema.Struct({
  documentId: DocumentId,
  model: Schema.optionalKey(ModelId),
  baseRevision: Revision,
  markdown: Schema.String.check(Schema.isMaxLength(MAX_MARKDOWN_LENGTH)),
  target: TextRange,
  focus: Schema.optionalKey(Schema.String.check(Schema.isBetweenLength(1, MAX_TARGET_LENGTH))),
  instruction: Instruction,
  history: Schema.Array(Turn).check(Schema.isMaxLength(MAX_HISTORY_TURNS)),
}).check(Schema.makeFilter(({ markdown, target, focus }) =>
  target.to <= markdown.length && target.to - target.from <= MAX_TARGET_LENGTH &&
    (!target.emptyLine || (focus === undefined && coversEmptyLine(markdown, target))) ||
  { path: ["target"], issue: "The target must fit the document and cover a passage or a whole empty line." },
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
