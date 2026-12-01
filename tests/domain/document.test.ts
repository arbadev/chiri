import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { applySuggestion, editDocument, isStale } from "../../src/domain/document";
import { Document, Revision, Suggestion, SuggestionId, TextRange } from "../../src/domain/model";
import { document, otherId, suggestion } from "../fixtures/eng-2";

test("document and suggestion decode from wire values; brands and range constraints reject invalid values", () => {
  expect(Effect.runSync(Schema.decodeUnknownEffect(Document)(document))).toEqual(document);
  expect(Effect.runSync(Schema.decodeUnknownEffect(Suggestion)(suggestion))).toEqual(suggestion);
  for (const id of ["", "not-a-uuid"]) expect(Schema.is(Document)({ ...document, id })).toBe(false);
  for (const revision of [-1, 1.5, Infinity]) expect(Schema.is(Revision)(revision)).toBe(false);
  expect(Schema.is(Revision)(0)).toBe(true);
  expect(Schema.is(SuggestionId)("")).toBe(false);
  for (const range of [{ from: -1, to: 1 }, { from: 1, to: 1 }, { from: 2, to: 1 }, { from: 0.5, to: 1 }]) {
    expect(Schema.is(TextRange)(range)).toBe(false);
  }
  expect(Schema.is(Suggestion)({ ...suggestion, original: "" })).toBe(false);
});

test("apply splices exactly the UTF-16 target, keeps the stable id, advances one revision and leaves the draft alone", () => {
  expect(isStale(suggestion, document)).toBe(false);
  expect(Effect.runSync(applySuggestion(document, suggestion))).toEqual({
    id: document.id, revision: 4, markdown: "# 📝 Notes\n\nDeadlines matter.\n\nNext steps.",
  });
  expect(document.revision).toBe(3);
  expect(document.markdown).toContain(suggestion.original);
});

test.each([
  ["another document", { ...document, id: otherId, revision: Revision.make(2) }, "DocumentMismatch"],
  ["different revision", { ...document, revision: Revision.make(4) }, "StaleSuggestion"],
  ["different target text at the same revision", { ...document, markdown: document.markdown.replace("Deadlines", "Revisions") }, "StaleSuggestion"],
] as const)("apply refuses %s", (_, current, tag) => {
  expect(isStale(suggestion, current)).toBe(true);
  expect(Effect.runSync(Effect.flip(applySuggestion(current, suggestion)))._tag).toBe(tag);
});

test("an unchanged edit is the same document; a changed edit keeps its id and advances once", () => {
  expect(editDocument(document, document.markdown)).toBe(document);
  expect(editDocument(document, "new")).toEqual({ ...document, revision: 4, markdown: "new" });
});
