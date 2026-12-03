import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { applySuggestion, carrySuggestion, editDocument, isStale } from "../../src/domain/document";
import { Document, Revision, Suggestion, SuggestionId, TextRange } from "../../src/domain/model";
import { document, original, otherId, suggestion, target } from "../fixtures/eng-2";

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

test("carrying follows the passage through an edit anywhere outside it and refuses one inside it", () => {
  const later = { ...document, revision: Revision.make(9) };
  for (let at = 0; at <= document.markdown.length; at++) {
    const current = { ...later, markdown: document.markdown.slice(0, at) + "x" + document.markdown.slice(at) };
    const from = target.from + (at <= target.from ? 1 : 0), moved = { from, to: from + original.length };
    const carried = Effect.runSync(Effect.result(carrySuggestion(suggestion, current, moved)));
    if (at > target.from && at < target.to) {
      expect(carried).toMatchObject({ failure: { _tag: "StaleSuggestion" } });
      continue;
    }
    expect(carried).toMatchObject({ success: { ...suggestion, baseRevision: 9, target: moved } });
    const applied = Effect.runSync(Effect.flatMap(carrySuggestion(suggestion, current, moved), next => applySuggestion(current, next)));
    expect(applied.markdown).toBe(current.markdown.slice(0, from) + suggestion.replacement + current.markdown.slice(moved.to));
  }
});

test.each([
  ["another document", { ...document, id: otherId }, target, "DocumentMismatch"],
  ["a target over other text", document, { from: 0, to: original.length }, "StaleSuggestion"],
  ["a passage joined to its neighbour", { ...document, markdown: document.markdown.replace(`${original}\n\n`, `${original} `) }, { from: target.from, to: document.markdown.length - 1 }, "StaleSuggestion"],
  ["a target past the end", { ...document, markdown: original }, { from: 0, to: original.length + 1 }, "StaleSuggestion"],
] as const)("carrying refuses %s", (_, current, at, tag) => {
  expect(Effect.runSync(Effect.flip(carrySuggestion(suggestion, current, at)))._tag).toBe(tag);
});

test("an empty line carries through a neighbour's marker change, not a filled line or an untagged target", () => {
  const blank = { ...suggestion, original: "&nbsp;", target: { from: 5, to: 11, emptyLine: true as const } };
  const current = { ...document, markdown: "A\n\n\n\n&nbsp;\n\nZ" };
  expect(Effect.runSync(applySuggestion(current, blank)).markdown).toBe(`A\n\n\n\n${blank.replacement}\n\nZ`);
  const next = editDocument(current, "A\n\nB\n\n\n\nZ"), target = { from: 6, to: 6, emptyLine: true as const };
  expect(Effect.runSync(carrySuggestion(blank, next, target))).toMatchObject({ original: "", target });
  for (const at of [{ from: 6, to: 6 }, { ...target, from: 3, to: 4 }]) {
    expect(Effect.runSync(Effect.flip(carrySuggestion(blank, next, at)))._tag).toBe("StaleSuggestion");
  }
});

test("an ordinary Accept fits exactly at the document limit, but not after another character is stored elsewhere", () => {
  const wider = { ...suggestion, replacement: original + "🪴" };
  const base = { ...document, markdown: document.markdown.padEnd(99_998, "x") };
  expect(Effect.runSync(applySuggestion(base, wider)).markdown.length).toBe(100_000);
  const latest = editDocument(base, base.markdown + "!");
  const carried = Effect.runSync(carrySuggestion(wider, latest, wider.target)); // Same passage; the final splice no longer fits.
  expect(Effect.runSync(Effect.flip(applySuggestion(latest, carried)))._tag).toBe("StaleSuggestion");
  expect(editDocument(base, base.markdown + "!!!").markdown.length).toBe(100_001); // Manual local writing is not capped.
});

test("apply never splices a target whose span is not exactly its original", () => {
  const inverted = { ...suggestion, original: "", target: { from: 9, to: 2 } };
  expect(isStale(inverted, document)).toBe(true);
  expect(Effect.runSync(Effect.flip(applySuggestion(document, inverted)))._tag).toBe("StaleSuggestion");
});
