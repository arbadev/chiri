import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import type { Generation, SuggestionGenerator, SuggestionGeneratorError } from "../../src/application/ports/suggestion-generator";
import { original, request } from "../fixtures/eng-2";

/** A generation's draft, or its typed failure: what `generate` returned before it carried usage. */
export const draftOf = (generation: Effect.Effect<Generation>) => Effect.flatMap(generation, ({ draft }) => Effect.fromResult(draft));

const expectedFailures = {
  undecodable: "InvalidGeneratorOutput", refusal: "GeneratorRefused",
  unauthorized401: "GeneratorMisconfigured", forbidden403: "GeneratorMisconfigured", rateLimited429: "GeneratorRateLimited",
  provider5xx: "GeneratorUnavailable", networkError: "GeneratorUnavailable", timeout: "GeneratorUnavailable",
} as const satisfies Record<string, SuggestionGeneratorError["_tag"]>;

type Scenario = { readonly fetch: typeof fetch; readonly instruction?: string };
export type GeneratorScenarios = Record<keyof typeof expectedFailures, Scenario> & {
  readonly success: Scenario & { readonly expected: { readonly replacement: string; readonly rationale: string } };
  /** A successful reply that carries no usage. */
  readonly unmetered: Scenario;
};

export function suggestionGeneratorContract(name: string, make: (fetch: typeof globalThis.fetch) => typeof SuggestionGenerator.Service, scenarios: GeneratorScenarios) {
  describe(`${name}: SuggestionGenerator`, () => {
    function generation(scenario: Scenario) {
      const { markdown, target, instruction, history } = request;
      return make(scenario.fetch).generate({ markdown, target, original, instruction: scenario.instruction ?? instruction, history });
    }
    const generate = (scenario: Scenario) => draftOf(generation(scenario));
    test("success returns the decoded replacement and rationale", async () => {
      expect(await Effect.runPromise(generate(scenarios.success))).toEqual(scenarios.success.expected);
    });
    for (const key of Object.keys(expectedFailures) as Array<keyof typeof expectedFailures>) {
      test(`${key} → ${expectedFailures[key]}`, async () => {
        const failure = await Effect.runPromise(Effect.flip(generate(scenarios[key])));
        expect(failure._tag).toBe(expectedFailures[key]);
        expect(failure.message).not.toContain(original);
      });
    }
    test("usage is reported or unavailable, never invented: a request that got no answer reports nothing", async () => {
      for (const key of ["success", ...Object.keys(expectedFailures)] as Array<keyof GeneratorScenarios>) {
        const { usage } = await Effect.runPromise(generation(scenarios[key]));
        for (const count of [usage.inputTokens, usage.outputTokens]) expect(count === "unavailable" || (Number.isInteger(count) && count >= 0)).toBe(true);
        if (usage.cost !== "unavailable") expect(usage.cost.usd).toBeGreaterThanOrEqual(0);
        if (["unauthorized401", "forbidden403", "rateLimited429", "provider5xx", "networkError", "timeout"].includes(key)) {
          expect(usage).toMatchObject({ inputTokens: "unavailable", outputTokens: "unavailable", cost: "unavailable" });
        }
      }
      // A reply that succeeds without usage is not free: nothing was reported.
      const unmetered = await Effect.runPromise(generation(scenarios.unmetered));
      expect(unmetered.draft._tag).toBe("Success");
      expect(unmetered.usage).toMatchObject({ inputTokens: "unavailable", outputTokens: "unavailable", cost: "unavailable" });
    });
  });
}
