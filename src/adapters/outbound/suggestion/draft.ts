import { Effect, Schema, SchemaGetter } from "effect";
import { InvalidGeneratorOutput } from "../../../domain/errors";
import { MAX_MARKDOWN_LENGTH } from "../../../domain/limits";

const rationaleLimit = 200;
const words = new Intl.Segmenter("en", { granularity: "word" });

function clipRationale(text: string) {
  text = text.replace(/[\s\u0085]+/gu, " ").trim();
  if (text.length <= rationaleLimit) return text;
  const end = words.segment(text).containing(rationaleLimit)!.index;
  // If not even the first word fits, mark the omission rather than losing the suggestion.
  return text.slice(0, end).trimEnd() || "…";
}

export const SuggestionDraft = Schema.Struct({
  // Keep the provider-compatible wire schema; the decoded draft must fit back into refinement history.
  replacement: Schema.String.pipe(Schema.decodeTo(Schema.String.check(Schema.isMaxLength(MAX_MARKDOWN_LENGTH)))),
  rationale: Schema.String.pipe(Schema.decodeTo(
    Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(rationaleLimit)),
    { decode: SchemaGetter.transform(clipRationale), encode: SchemaGetter.passthrough() },
  )),
});
export type SuggestionDraft = typeof SuggestionDraft.Type;

const strict = { onExcessProperty: "error" } as const;
export const suggestionDraftJsonSchema = Schema.toJsonSchemaDocument(SuggestionDraft, strict).schema;
const fromJson = Schema.decodeUnknownEffect(Schema.fromJsonString(SuggestionDraft), strict);

export function decodeDraft(text: string, privateField?: (field: string) => boolean): Effect.Effect<SuggestionDraft, InvalidGeneratorOutput> {
  return fromJson(text).pipe(
    Effect.mapError(() => new InvalidGeneratorOutput()),
    // The strictly decoded wire rationale can contain a whole credential even if clipping hides part of it.
    Effect.flatMap(draft => privateField && (privateField(draft.replacement) || privateField(draft.rationale) || privateField(JSON.parse(text).rationale))
      ? Effect.fail(new InvalidGeneratorOutput()) : Effect.succeed(draft)),
  );
}
