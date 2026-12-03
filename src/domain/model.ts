import { Schema } from "effect";
import { MAX_INSTRUCTION_LENGTH, MAX_MARKDOWN_LENGTH, MIN_INSTRUCTION_LENGTH } from "./limits";

export const DocumentId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("DocumentId"));
export type DocumentId = typeof DocumentId.Type;

export const ModelId = Schema.String.check(Schema.isMaxLength(200), Schema.isPattern(/^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)?(?::[a-z0-9-]+)?$/i));

const Offset = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const Revision = Offset.pipe(Schema.brand("Revision"));
export type Revision = typeof Revision.Type;

export const SuggestionId = Schema.NonEmptyString.pipe(Schema.brand("SuggestionId"));
export type SuggestionId = typeof SuggestionId.Type;

export const Document = Schema.Struct({ id: DocumentId, revision: Revision, markdown: Schema.String });
export type Document = typeof Document.Type;

export const TextRange = Schema.Struct({ from: Offset, to: Offset, emptyLine: Schema.optionalKey(Schema.Literal(true)) }).check(
  Schema.makeFilter(({ from, to, emptyLine }) => from < to || (emptyLine && from === to) || "The target must cover a passage or an empty line."),
);
export type TextRange = typeof TextRange.Type;

// Consecutive empty paragraphs after the first have a storage marker, not six characters of prose.
export const emptyParagraph = (markdown: string) => markdown === "" || markdown === "&nbsp;";
export function coversEmptyLine(markdown: string, { from, to }: TextRange) {
  if (to > markdown.length || !emptyParagraph(markdown.slice(from, to)) ||
      (from !== 0 && !markdown.endsWith("\n\n", from)) || (to !== markdown.length && !markdown.startsWith("\n\n", to))) return false;
  // shortcut: noncanonical indented fences aren't recognized; parse them if a non-editor client is introduced.
  let fence = "";
  for (const [, run, info] of markdown.slice(0, from).matchAll(/^(`{3,}|~{3,})([^\n]*)$/gm)) {
    if (fence) { if (run!.startsWith(fence) && !info!.trim()) fence = ""; }
    else if (run![0] === "~" || !info!.includes("`")) fence = run!;
  }
  return !fence;
}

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
  model: Schema.optionalKey(ModelId),
  instruction: Schema.String,
  history: Schema.Array(Turn),
}).check(Schema.makeFilter(({ target, original }) =>
  target.to - target.from === original.length && (!target.emptyLine || emptyParagraph(original)) || "The target must cover the original text.",
));
export type Suggestion = typeof Suggestion.Type;
