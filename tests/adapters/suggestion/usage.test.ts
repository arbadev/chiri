import { Effect, Result } from "effect";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { callClaude } from "../../../src/adapters/outbound/suggestion/claude";
import { fakeSuggestionGenerator } from "../../../src/adapters/outbound/suggestion/fake";
import { callOpenRouter } from "../../../src/adapters/outbound/suggestion/openrouter";
import { estimateCost } from "../../../src/adapters/outbound/suggestion/prices";
import { original, request } from "../../fixtures/eng-2";
import message from "../../fixtures/providers/claude/message.json";
import completions from "../../fixtures/providers/openrouter/completions.json";

const input = { ...request, original };
const canned = (body: unknown, status = 200): typeof fetch => async () => Response.json(body, { status });
const unavailable = { inputTokens: "unavailable", outputTokens: "unavailable", cost: "unavailable" } as const;
// Assembled at run time so no key-shaped literal sits in the repository.
const anthropicKey = ["sk", "ant", "api03", "T".repeat(24)].join("-");
const openRouterKey = ["sk", "or", "v1", "T".repeat(24)].join("-");

beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", anthropicKey);
  vi.stubEnv("OPENROUTER_API_KEY", openRouterKey);
  vi.stubEnv("OPENROUTER_MODEL", "anthropic/claude-sonnet-5.5");
  vi.stubEnv("OPENROUTER_EFFORT", undefined);
  for (const name of ["ANTHROPIC_WORKSPACE_ID", "CLAUDE_MODEL", "CLAUDE_EFFORT", "CLAUDE_REFUSAL_FALLBACK"]) vi.stubEnv(name, undefined);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("price table", () => {
  test("a known usage gives the expected cost exactly; an unknown model gives unavailable", () => {
    expect(estimateCost("claude-opus-5-5", 569, 810)).toBe(0.018476);
    expect(estimateCost("claude-sonnet-5-5", 569, 810)).toBe(0.009238);
    expect(estimateCost("claude-haiku-5-5", 569, 810)).toBe(0.0004619);
    expect(estimateCost("anthropic/claude-sonnet-5.5", 90, 15)).toBe(0.00033);
    expect(estimateCost("claude-opus-5-5", 569, 810, 1.1)).toBe(0.0203236);
    for (const model of ["claude-mythos-preview", "anthropic/claude-sonnet-5.5-20260928", "unavailable", "constructor", ""]) {
      expect(estimateCost(model, 569, 810)).toBe("unavailable");
    }
  });

  test("Haiku prompts over 100,000 tokens use its long-prompt rates", () => {
    expect(estimateCost("claude-haiku-5-5", 100_000, 100)).toBe(0.01005);
    expect(estimateCost("claude-haiku-5-5", 100_001, 100)).toBe(0.0502505);
  });

  test.each([
    ["anthropic/claude-haiku-5.5", 100_000, 0.01005, 0.0502505],
    ["openai/gpt-6-luna", 272_000, 0.02725, 0.0544752],
  ] as const)("%s switches rates only over the listed threshold", (model, threshold, base, long) => {
    expect(estimateCost(model, threshold, 100)).toBe(base);
    expect(estimateCost(model, threshold + 1, 100)).toBe(long);
  });
});

describe("Claude usage", () => {
  const run = (body: unknown, status?: number) => Effect.runPromise(callClaude(input, canned(body, status))).then(({ usage }) => usage);

  test("one completed attempt carries its serving model, counts and estimated cost", async () => {
    expect(await run(message)).toEqual({ model: "claude-opus-5-5", inputTokens: 137, outputTokens: 21, cost: { usd: 0.000968, source: "estimate" } });
    const single = { ...message.usage, iterations: [{ type: "message", model: "claude-opus-5-5", ...message.usage }] };
    expect((await run({ ...message, usage: single })).cost).toEqual({ usd: 0.000968, source: "estimate" });
  });

  test("US-only inference costs 1.1 times the table", async () => {
    expect((await run({ ...message, usage: { ...message.usage, inference_geo: "us" } })).cost).toEqual({ usd: 0.0010648, source: "estimate" });
    expect((await run({ ...message, usage: { ...message.usage, inference_geo: "global" } })).cost).toEqual({ usd: 0.000968, source: "estimate" });
  });

  test("a refusal keeps its reported tokens, but its charge depends on category and timing, so cost is unavailable", async () => {
    expect(await run({ ...message, stop_reason: "refusal" })).toEqual({ model: "claude-opus-5-5", inputTokens: 137, outputTokens: 21, cost: "unavailable" });
  });

  test("a paid attempt that hit its token limit is still priced", async () => {
    expect((await run({ ...message, stop_reason: "max_tokens" })).cost).toEqual({ usd: 0.000968, source: "estimate" });
  });

  test("reported cache tokens are carried and leave the cost unavailable; zero counts are not cache use", async () => {
    expect(await run({ ...message, usage: { ...message.usage, cache_read_input_tokens: 40, cache_creation_input_tokens: 0 } }))
      .toEqual({ model: "claude-opus-5-5", inputTokens: 137, outputTokens: 21, cacheReadTokens: 40, cost: "unavailable" });
    expect(await run({ ...message, usage: { ...message.usage, cache_read_input_tokens: 0, cache_creation_input_tokens: 9 } }))
      .toEqual({ model: "claude-opus-5-5", inputTokens: 137, outputTokens: 21, cacheWriteTokens: 9, cost: "unavailable" });
    expect((await run({ ...message, usage: { ...message.usage, cache_read_input_tokens: 0, cache_creation_input_tokens: null } })).cost)
      .toEqual({ usd: 0.000968, source: "estimate" });
  });

  test("an unpriced or unsafe serving model is never guessed", async () => {
    expect(await run({ ...message, model: "claude-mythos-preview" })).toEqual({ model: "claude-mythos-preview", inputTokens: 137, outputTokens: 21, cost: "unavailable" });
    for (const model of [`claude-${anthropicKey}`, "gpt-4o", 17, "claude-" + "9".repeat(200)]) {
      expect(await run({ ...message, model })).toEqual({ model: "unavailable", inputTokens: 137, outputTokens: 21, cost: "unavailable" });
    }
  });

  test("a failed request reports nothing, and nothing is zero", async () => {
    expect(await run({ type: "error", error: { type: "overloaded_error", message: "busy" } }, 529)).toEqual({ model: "unavailable", ...unavailable });
    vi.stubEnv("ANTHROPIC_API_KEY", undefined);
    expect(await run(message)).toEqual({ model: "unavailable", ...unavailable });
  });
});

describe("OpenRouter usage", () => {
  const run = (body: unknown) => Effect.runPromise(callOpenRouter(input, canned(body))).then(({ usage }) => usage);
  const success = { ...completions.success, model: "anthropic/claude-sonnet-5.5" };

  test("the cost OpenRouter reports wins and is labelled reported; otherwise the table estimates", async () => {
    expect(await run({ ...success, usage: { ...success.usage, cost: 0.00042 } }))
      .toEqual({ model: "anthropic/claude-sonnet-5.5", inputTokens: 90, outputTokens: 15, cost: { usd: 0.00042, source: "reported" } });
    expect(await run(success)).toEqual({ model: "anthropic/claude-sonnet-5.5", inputTokens: 90, outputTokens: 15, cost: { usd: 0.00033, source: "estimate" } });
  });

  test.each(["anthropic/claude-haiku-5.5", "openai/gpt-6-luna"])("falls back to the listed price for serving model %s", async model => {
    expect((await run({ ...success, model })).cost).toEqual({ usd: 0.0000165, source: "estimate" });
  });

  test("cache tokens are carried; without a reported cost they leave it unavailable", async () => {
    const cached = { ...success.usage, prompt_tokens_details: { cached_tokens: 60, cache_write_tokens: 0 } };
    expect(await run({ ...success, usage: cached }))
      .toEqual({ model: "anthropic/claude-sonnet-5.5", inputTokens: 90, outputTokens: 15, cacheReadTokens: 60, cost: "unavailable" });
    expect((await run({ ...success, usage: { ...cached, cost: 0.0002 } })).cost).toEqual({ usd: 0.0002, source: "reported" });
    // An unreadable cache breakdown keeps the token totals but rules out a guess.
    const unreadable = { ...success.usage, prompt_tokens_details: { cached_tokens: "some" } };
    expect(await run({ ...success, usage: unreadable })).toEqual({ model: "anthropic/claude-sonnet-5.5", inputTokens: 90, outputTokens: 15, cost: "unavailable" });
    expect((await run({ ...success, usage: { ...unreadable, cost: 0.0002 } })).cost).toEqual({ usd: 0.0002, source: "reported" });
  });

  test("a paid completion that fails to decode keeps the usage it reported", async () => {
    const { draft, usage } = await Effect.runPromise(callOpenRouter(input, canned({ ...success, choices: "malformed", usage: { ...success.usage, cost: 0.00042 } })));
    expect(Result.isFailure(draft) && draft.failure._tag).toBe("InvalidGeneratorOutput");
    expect(usage).toEqual({ model: "anthropic/claude-sonnet-5.5", inputTokens: 90, outputTokens: 15, cost: { usd: 0.00042, source: "reported" } });
  });

  test("with the writer's own provider key the reported fee is not the spend", async () => {
    expect((await run({ ...success, usage: { ...success.usage, cost: 0.00001, is_byok: true } })).cost).toBe("unavailable");
  });

  test("an unknown slug, a malformed cost or an echoed key is not guessed", async () => {
    expect((await run({ ...success, model: "test/served" })).cost).toBe("unavailable");
    // A malformed reported cost is not replaced by an estimate, but the reported tokens stay.
    expect(await run({ ...success, usage: { ...success.usage, cost: -1 } })).toEqual({ model: "anthropic/claude-sonnet-5.5", inputTokens: 90, outputTokens: 15, cost: "unavailable" });
    expect((await run({ ...success, model: `vendor/${openRouterKey}` })).model).toBe("unavailable");
    expect(await run({ error: { code: 502, message: "upstream" } })).toEqual({ model: "unavailable", ...unavailable });
  });
});

test("the fake calls no model, so it labels itself and reports nothing", async () => {
  for (const instruction of ["Improve", "noop", "fail:GeneratorRefused"]) {
    const { usage } = await Effect.runPromise(fakeSuggestionGenerator.generate({ ...input, instruction }));
    expect(usage).toEqual({ model: "deterministic-fake", ...unavailable });
  }
});
