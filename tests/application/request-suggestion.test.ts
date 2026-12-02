import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { FakeSuggestionGenerator } from "../../src/adapters/outbound/suggestion/fake";
import { requestSuggestion } from "../../src/application/request-suggestion";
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
