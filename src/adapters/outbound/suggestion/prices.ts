interface Rate { readonly input: number; readonly output: number }

/**
 * US dollars per million tokens at standard rates: global inference, standard speed, no batch, no prompt cache.
 * Claude models: https://platform.claude.com/docs/en/about-claude/pricing (model pricing table), read 2026-12-01.
 * OpenRouter: https://openrouter.ai/api/v1/models (`pricing`, US dollars per token), read 2026-12-01 (Sonnet) and 2026-12-03 (Haiku, Luna).
 */
const prices = new Map<string, Rate & { readonly longPrompt?: Rate & { readonly over: number } }>([
  ["claude-opus-5-5", { input: 4, output: 20 }],
  ["claude-sonnet-5-5", { input: 2, output: 10 }],
  ["claude-haiku-5-5", { input: 0.1, output: 0.5, longPrompt: { over: 100_000, input: 0.5, output: 2.5 } }],
  ["anthropic/claude-sonnet-5.5", { input: 2, output: 10 }],
  ["anthropic/claude-haiku-5.5", { input: 0.1, output: 0.5, longPrompt: { over: 100_000, input: 0.5, output: 2.5 } }],
  ["openai/gpt-6-luna", { input: 0.1, output: 0.5, longPrompt: { over: 272_000, input: 0.2, output: 0.75 } }],
]);

/** US-only inference (`inference_geo: "us"`) costs 1.1x on Claude 4.6 and later (same page, data residency pricing). */
export const usInferenceMultiplier = 1.1;

export function estimateCost(model: string, inputTokens: number, outputTokens: number, multiplier = 1): number | "unavailable" {
  const price = prices.get(model);
  if (!price) return "unavailable";
  const rate = price.longPrompt && inputTokens > price.longPrompt.over ? price.longPrompt : price;
  // Whole nano-dollars, so a known usage gives one exact figure.
  return Math.round((inputTokens * rate.input + outputTokens * rate.output) * multiplier * 1000) / 1e9;
}
