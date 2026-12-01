import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { decodeDraft, SuggestionDraft, suggestionDraftJsonSchema } from "../../../src/adapters/outbound/suggestion/draft";
import { InvalidGeneratorOutput } from "../../../src/domain/errors";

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

test.each([
  "private input", "{}", "null", "[]", '{"replacement": "x"}', '{"replacement": 2, "rationale": "private input"}',
  '{"replacement":"x","rationale":"  "}', '{"replacement":"x","rationale":"OK.","extra":"private input"}',
  '```json\n{"replacement":"x","rationale":"OK."}\n```',
])("rejects malformed or out-of-contract output with a content-free typed failure (%#)", (text) => {
  const failure = Effect.runSync(Effect.flip(decodeDraft(text)));
  expect(failure).toBeInstanceOf(InvalidGeneratorOutput);
  expect(failure.message).toBe("The model returned an unreadable suggestion.");
});
