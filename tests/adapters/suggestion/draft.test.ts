import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { decodeDraft, SuggestionDraft, suggestionDraftJsonSchema } from "../../../src/adapters/outbound/suggestion/draft";
import { InvalidGeneratorOutput } from "../../../src/domain/errors";
import { MAX_MARKDOWN_LENGTH } from "../../../src/domain/limits";

const replacement = "  > Keep the **Markdown**.\r\n";
const decode = (rationale: string) => Effect.runSync(decodeDraft(JSON.stringify({ replacement, rationale })));

test("both providers get the same closed object with two required plain strings", () => {
  expect(suggestionDraftJsonSchema).toEqual({
    type: "object", properties: { replacement: { type: "string" }, rationale: { type: "string" } },
    required: ["replacement", "rationale"], additionalProperties: false,
  });
});

test("preserves replacement bytes and a rationale exactly at the limit", () => {
  const rationale = "x".repeat(200);
  expect(decode(rationale)).toEqual({ replacement, rationale });
  expect(Schema.is(SuggestionDraft)({ replacement, rationale: rationale + "!" })).toBe(false);
});

test("the delivered reason fits one line without changing the Markdown", () => {
  expect(decode("  Kept Friday,\r\n  the signed form\u2028and the deadline.  "))
    .toEqual({ replacement, rationale: "Kept Friday, the signed form and the deadline." });
});

test("a private value formed by normalizing the reason is not delivered either", () => {
  const result = decodeDraft(JSON.stringify({ replacement, rationale: "private\nmarker" }), field => field.includes("private marker"));
  expect(Effect.runSync(Effect.flip(result))).toBeInstanceOf(InvalidGeneratorOutput);
});

test("keeps the last complete word rather than failing or splitting the next one", () => {
  const prefix = "This helps ".repeat(18).trimEnd();
  expect(decode(`${prefix} readability.`)).toEqual({ replacement, rationale: prefix });
  expect(decode(`${"x".repeat(200)} and more`).rationale).toBe("x".repeat(200));
});

test("a single oversize word cannot cost the writer the edit", () => {
  expect(decode("x".repeat(201))).toEqual({ replacement, rationale: "…" });
});

test("an empty replacement can propose a deletion", () => {
  expect(Effect.runSync(decodeDraft('{"replacement":"","rationale":"Removed the duplicate."}')).replacement).toBe("");
});

test("a replacement must fit in a refinement turn; never silently truncate it", () => {
  const atLimit = "x".repeat(MAX_MARKDOWN_LENGTH);
  const wire = (replacement: string) => JSON.stringify({ replacement, rationale: "Edited." });
  expect(Effect.runSync(decodeDraft(wire(atLimit))).replacement.length).toBe(MAX_MARKDOWN_LENGTH);
  expect(Effect.runSync(Effect.flip(decodeDraft(wire(atLimit + "!"))))).toBeInstanceOf(InvalidGeneratorOutput);
});

test.each([
  "", '{"replacement":"partial', "private input", "{}", "null", "[]", '{"replacement": "x"}', '{"replacement": 2, "rationale": "private input"}',
  '{"replacement":"x","rationale":"  "}', '{"replacement":"x","rationale":"OK.","extra":"private input"}',
  '```json\n{"replacement":"x","rationale":"OK."}\n```',
])("rejects malformed or out-of-contract output with a content-free typed failure (%#)", (text) => {
  const failure = Effect.runSync(Effect.flip(decodeDraft(text)));
  expect(failure).toBeInstanceOf(InvalidGeneratorOutput);
  expect(failure.message).toBe("The model returned an unreadable suggestion.");
});
