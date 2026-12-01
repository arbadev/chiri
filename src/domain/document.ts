import { Effect } from "effect";
import { DocumentMismatch, StaleSuggestion } from "./errors";
import { Revision, type Document, type Suggestion } from "./model";

export function isStale(suggestion: Suggestion, document: Document): boolean {
  const { target: { from, to } } = suggestion;
  return suggestion.documentId !== document.id || suggestion.baseRevision !== document.revision ||
    to > document.markdown.length || document.markdown.slice(from, to) !== suggestion.original;
}

export function editDocument(document: Document, markdown: string): Document {
  return document.markdown === markdown ? document : { ...document, markdown, revision: Revision.make(document.revision + 1) };
}

// shortcut: reads the inline Markdown this editor writes in a heading (escapes, code, &lt; &gt; &amp; &quot;, marks, links,
// <u>, <br>) and leaves other syntax as typed; use a Markdown parser if titles must follow Markdown from elsewhere.
const markup = /\\([!-/:-@[-`{-~])|(`+)([^`]|[^`].*?[^`])\2(?!`)|&(lt|gt|amp|quot);|<\/?(?:u|br)\s*\/?>|\]\((?:[^()]|\([^()]*\))*\)|[*_~[]/g;
const entities: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: "\"" };
// A code span drops one space from each end when both ends have one and something else is inside.
const codeText = (code: string) => code.replace(/^ (.*[^ ].*) $/, "$1");

// The text of the heading that opens the document, as the editor's header shows it; null when it opens with anything else.
export function documentTitle(markdown: string): string | null {
  const heading = /^ {0,3}#{1,6}(?:[ \t]([^\n]*))?(?:\n|$)/.exec(markdown)?.[1] ?? "";
  return heading.replace(/(?:^|[ \t])#+[ \t]*$/, "")
    .replace(markup, (_, escaped?: string, _ticks?: string, code?: string, entity?: string) => escaped ?? (code === undefined ? entities[entity ?? ""] ?? "" : codeText(code)))
    .trim() || null;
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
