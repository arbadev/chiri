import { DocumentId, Revision, SuggestionId, type Document, type Suggestion } from "../../src/domain/model";
import type { SuggestionRequest } from "../../src/domain/request";

export const document: Document = {
  id: DocumentId.make("33462712-cfd7-4330-b1cb-bfad148edc72"), revision: Revision.make(3),
  markdown: "# 📝 Notes\n\nDeadlines are very important.\n\nNext steps.",
};
export const otherId = DocumentId.make("4480e72b-88dc-407c-93cb-843d5ef7f3ee");
export const original = "Deadlines are very important.";
const from = document.markdown.indexOf(original);
export const target = { from, to: from + original.length };
export const request: SuggestionRequest = {
  documentId: document.id, baseRevision: document.revision, markdown: document.markdown, target, instruction: "Improve", history: [],
};
export const suggestion: Suggestion = {
  id: SuggestionId.make("suggestion-1"), documentId: document.id, baseRevision: document.revision, target, original,
  replacement: "Deadlines matter.", rationale: "Remove filler.", instruction: request.instruction, history: [],
};
