import { Effect } from "effect";
import { expect, test } from "vitest";
import { MAX_HISTORY_TURNS, MAX_INSTRUCTION_LENGTH, MAX_MARKDOWN_LENGTH, MAX_TARGET_LENGTH } from "../../src/domain/limits";
import { decodeSuggestionRequest } from "../../src/domain/request";
import { request } from "../fixtures/eng-2";

const turn = { instruction: "Shorten", replacement: "One." };
const sentinel = "private document material";

test("accepts all four inclusive upper limits and the lower target/instruction limits", () => {
  const max = { ...request, markdown: "a".repeat(MAX_MARKDOWN_LENGTH),
    target: { from: MAX_MARKDOWN_LENGTH - MAX_TARGET_LENGTH, to: MAX_MARKDOWN_LENGTH },
    instruction: "x".repeat(MAX_INSTRUCTION_LENGTH), history: Array.from({ length: MAX_HISTORY_TURNS }, () => turn) };
  expect(Effect.runSync(decodeSuggestionRequest(max))).toEqual(max);
  const min = { ...request, markdown: "a", instruction: "x", target: { from: 0, to: 1 } };
  expect(Effect.runSync(decodeSuggestionRequest(min))).toEqual(min);
});

test.each([
  ["body", null], ["documentId", { ...request, documentId: sentinel }],
  ["baseRevision", { ...request, baseRevision: -1 }], ["baseRevision", { ...request, baseRevision: 0.5 }],
  ["markdown", { ...request, markdown: "x".repeat(MAX_MARKDOWN_LENGTH + 1) }],
  ["target", { ...request, target: { from: 0, to: request.markdown.length + 1 } }],
  ["target", { ...request, markdown: "x".repeat(MAX_TARGET_LENGTH + 1), target: { from: 0, to: MAX_TARGET_LENGTH + 1 } }],
  ["target", { ...request, target: { from: 2, to: 1 } }], ["target", { ...request, target: { from: 1, to: 1 } }],
  ["instruction", { ...request, instruction: "" }], ["instruction", { ...request, instruction: "x".repeat(MAX_INSTRUCTION_LENGTH + 1) }],
  ["history", { ...request, history: Array.from({ length: MAX_HISTORY_TURNS + 1 }, () => turn) }],
  ["history", { ...request, history: [{ instruction: sentinel, replacement: 1 }] }],
  ["history", { ...request, history: [{ ...turn, instruction: "x".repeat(MAX_INSTRUCTION_LENGTH + 1) }] }],
  ["history", { ...request, history: [{ ...turn, replacement: "x".repeat(MAX_MARKDOWN_LENGTH + 1) }] }],
] as const)("InvalidRequest names only the rejected field %s", (field, input) => {
  const failure = Effect.runSync(Effect.flip(decodeSuggestionRequest(input)));
  expect(failure).toMatchObject({ _tag: "InvalidRequest", field, message: `Invalid ${field}.` });
  expect(failure.message).not.toContain(sentinel);
  expect(failure.message).not.toContain(request.markdown);
});
