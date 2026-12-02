import { Effect } from "effect";
import { DocumentMismatch, StaleSuggestion } from "./errors";
import { Revision, type Document, type Suggestion, type TextRange } from "./model";

export function isStale(suggestion: Suggestion, document: Document): boolean {
  const { target: { from, to }, original } = suggestion;
  return suggestion.documentId !== document.id || suggestion.baseRevision !== document.revision ||
    to > document.markdown.length || to - from !== original.length || document.markdown.slice(from, to) !== original;
}

// The stale rule: wherever its passage now is, a suggestion holds only while that Markdown is exactly its original.
export function carrySuggestion(suggestion: Suggestion, document: Document, target: TextRange): Effect.Effect<Suggestion, DocumentMismatch | StaleSuggestion> {
  if (document.id !== suggestion.documentId) return Effect.fail(new DocumentMismatch());
  const carried = { ...suggestion, baseRevision: document.revision, target };
  return isStale(carried, document) ? Effect.fail(new StaleSuggestion()) : Effect.succeed(carried);
}

export function editDocument(document: Document, markdown: string): Document {
  return document.markdown === markdown ? document : { ...document, markdown, revision: Revision.make(document.revision + 1) };
}

export function applySuggestion(document: Document, suggestion: Suggestion): Effect.Effect<Document, DocumentMismatch | StaleSuggestion> {
  if (document.id !== suggestion.documentId) return Effect.fail(new DocumentMismatch());
  if (isStale(suggestion, document)) return Effect.fail(new StaleSuggestion());
  const { from, to } = suggestion.target;
  return Effect.succeed({
    ...document,
    markdown: document.markdown.slice(0, from) + suggestion.replacement + document.markdown.slice(to),
    revision: Revision.make(document.revision + 1),
  });
}
