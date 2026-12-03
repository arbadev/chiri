import { Effect } from "effect";
import { DocumentMismatch, StaleSuggestion } from "./errors";
import { MAX_MARKDOWN_LENGTH } from "./limits";
import { coversEmptyLine, emptyParagraph, Revision, type Document, type Suggestion, type TextRange } from "./model";

export function isStale(suggestion: Suggestion, document: Document): boolean {
  const { target: { from, to }, original } = suggestion;
  return suggestion.documentId !== document.id || suggestion.baseRevision !== document.revision ||
    to > document.markdown.length || to - from !== original.length || document.markdown.slice(from, to) !== original ||
    (!!suggestion.target.emptyLine && (!coversEmptyLine(document.markdown, suggestion.target) ||
      document.markdown.length - original.length + suggestion.replacement.length > MAX_MARKDOWN_LENGTH));
}

// The stale rule: wherever its passage now is, a suggestion holds only while that Markdown is exactly its original.
export function carrySuggestion(suggestion: Suggestion, document: Document, target: TextRange): Effect.Effect<Suggestion, DocumentMismatch | StaleSuggestion> {
  if (document.id !== suggestion.documentId) return Effect.fail(new DocumentMismatch());
  if (target.emptyLine !== suggestion.target.emptyLine) return Effect.fail(new StaleSuggestion());
  // A change in the preceding paragraph can re-encode the mapped empty line without filling it.
  const original = target.emptyLine && emptyParagraph(suggestion.original) ? document.markdown.slice(target.from, target.to) : suggestion.original;
  const carried = { ...suggestion, baseRevision: document.revision, target, original };
  return isStale(carried, document) ? Effect.fail(new StaleSuggestion()) : Effect.succeed(carried);
}

export function editDocument(document: Document, markdown: string): Document {
  return document.markdown === markdown ? document : { ...document, markdown, revision: Revision.make(document.revision + 1) };
}

export function applySuggestion(document: Document, suggestion: Suggestion): Effect.Effect<Document, DocumentMismatch | StaleSuggestion> {
  if (document.id !== suggestion.documentId) return Effect.fail(new DocumentMismatch());
  if (isStale(suggestion, document)) return Effect.fail(new StaleSuggestion());
  const { from, to } = suggestion.target;
  const markdown = document.markdown.slice(0, from) + suggestion.replacement + document.markdown.slice(to);
  if (markdown.length > MAX_MARKDOWN_LENGTH) return Effect.fail(new StaleSuggestion());
  return Effect.succeed({ ...document, markdown, revision: Revision.make(document.revision + 1) });
}
