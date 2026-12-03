import { Effect, Result, Schema } from "effect";
import { expect, test } from "vitest";
import { FakeSuggestionGenerator } from "../../src/adapters/outbound/suggestion/fake";
import { SuggestionGenerator, unreportedUsage } from "../../src/application/ports/suggestion-generator";
import { requestSuggestion } from "../../src/application/request-suggestion";
import { applySuggestion } from "../../src/domain/document";
import { Suggestion } from "../../src/domain/model";
import { original, request } from "../fixtures/eng-2";

const generate = (input: unknown) => Effect.provide(requestSuggestion(input).pipe(Effect.flatMap(({ outcome }) => Effect.fromResult(outcome))), FakeSuggestionGenerator);

test("stamps a new suggestion id, document id, base revision and actual UTF-16 slice, not caller-supplied original", () => {
  const first = Effect.runSync(generate({ ...request, original: "a forged target value" }));
  expect(Schema.is(Suggestion)(first)).toBe(true);
  expect(first).toMatchObject({ original, target: request.target, documentId: request.documentId,
    baseRevision: request.baseRevision, history: request.history, instruction: request.instruction });
  expect(first.replacement).not.toBe(original);
  expect(Effect.runSync(generate(request)).id).not.toBe(first.id);
});

test.each([
  ["", "x".repeat(20_000), "success"], ["", "x".repeat(20_001), "InvalidGeneratorOutput"],
  ["a".repeat(99_996) + "\n\n", "🪴", "success"], ["a".repeat(99_997) + "\n\n", "🪴", "InvalidGeneratorOutput"],
  ["\n\n&nbsp;", "", "NoChangeSuggested"], ["\n\n&nbsp;", "  ", "NoChangeSuggested"], ["", "&nbsp;\n\n&nbsp;", "NoChangeSuggested"],
] as const)("empty-target generation keeps reported usage on success, refusal and bounds (%#)", (markdown, replacement, expected) => {
  const usage = { ...unreportedUsage, inputTokens: 12, outputTokens: 7 }, rationale = "One reason.";
  const to = markdown.length, from = markdown.endsWith("&nbsp;") ? to - 6 : to;
  const { outcome, usage: reported } = Effect.runSync(requestSuggestion({ ...request, markdown, target: { from, to, emptyLine: true } }).pipe(
    Effect.provideService(SuggestionGenerator, { generate: () => Effect.succeed({ draft: Result.succeed({ replacement, rationale }), usage }) })));
  expect(reported).toEqual(usage);
  expect(Result.isSuccess(outcome) ? "success" : outcome.failure._tag).toBe(expected);
});

test("an ordinary rewrite may reach the document limit exactly and the next Ask still works", () => {
  const passage = "Seed shelf by the kitchen door. We utilize maps.", markdown = `${passage}\n\n`.padEnd(99_991, "x".repeat(998) + "\n\n");
  const input = { ...request, markdown, target: { from: 0, to: passage.length }, instruction: "More formal" };
  const first = Effect.runSync(generate(input));
  const saved = Effect.runSync(applySuggestion({ id: request.documentId, revision: request.baseRevision, markdown }, first));
  expect(saved.markdown.length).toBe(100_000);
  const next = Effect.runSync(generate({ ...input, baseRevision: saved.revision, markdown: saved.markdown,
    target: { from: 0, to: first.replacement.length }, instruction: "Improve" }));
  expect(next.replacement).toBe("Seed shelf adjacent to the kitchen door. We use maps.");
});

test("ordinary generation leaves list-seam accounting to the serialized editor but still bounds the provider draft", () => {
  const markdown = "A\n\n1. R\n\n".padEnd(99_998, "x");
  const reply = (replacement: string) => Effect.runSync(requestSuggestion({ ...request, markdown, target: { from: 0, to: 1 } }).pipe(
    Effect.provideService(SuggestionGenerator, { generate: () => Effect.succeed({ draft: Result.succeed({ replacement, rationale: "List." }), usage: unreportedUsage }) })));
  expect(reply("1. B").outcome._tag).toBe("Success"); // Raw splice 100,001; joining the next list removes one newline.
  expect(reply("x".repeat(100_001)).outcome).toMatchObject({ _tag: "Failure", failure: { _tag: "InvalidGeneratorOutput" } });
});

test("invalid bounds fail validation before a scripted generator failure", () => {
  const invalid = { ...request, instruction: "fail:GeneratorRefused", target: { from: 1, to: request.markdown.length + 1 } };
  expect(Effect.runSync(Effect.flip(generate(invalid)))).toMatchObject({ _tag: "InvalidRequest", field: "target" });
});

test("noop preserves the rationale in a typed NoChangeSuggested without leaking the source into its message", () => {
  expect(Effect.runSync(Effect.flip(generate({ ...request, instruction: "noop" })))).toMatchObject({
    _tag: "NoChangeSuggested", rationale: "Demo mode: the original is unchanged.", message: "No change suggested.",
  });
});

test("a demo request or refinement with no applicable rule surfaces as NoChangeSuggested", () => {
  const markdown = "Cats chase mice.";
  for (const history of [[], [{ instruction: "Improve", replacement: "Rain falls nightly." }]]) {
    const error = Effect.runSync(Effect.flip(generate({ ...request, markdown, target: { from: 0, to: markdown.length }, history })));
    expect(error).toMatchObject({ _tag: "NoChangeSuggested", message: "No change suggested." });
    if (error._tag === "NoChangeSuggested") expect(error.rationale).toContain("an API key enables real suggestions");
  }
});

test.each(["GeneratorRefused", "GeneratorRateLimited", "GeneratorUnavailable", "InvalidGeneratorOutput", "GeneratorMisconfigured"])(
  "passes %s through the use case", (tag) => {
    const failure = Effect.runSync(Effect.flip(generate({ ...request, instruction: `fail:${tag}` })));
    expect(failure._tag).toBe(tag);
    expect(failure.message).not.toContain(original);
  },
);
