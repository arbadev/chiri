import { Schema, Struct } from "effect";
import type { SuggestionRequestError } from "../../../domain/errors";
import { ModelId, Suggestion } from "../../../domain/model";

export const ModelsResponse = Schema.Struct({
  provider: Schema.NonEmptyString, default: ModelId,
  models: Schema.NonEmptyArray(Schema.Struct({ id: ModelId, name: Schema.NonEmptyString })),
});

const names = new Map([
  ["openai/gpt-6-luna", "GPT Luna"], ["anthropic/claude-haiku-5.5", "Claude Haiku 5.5"],
  ["deepseek/deepseek-v4.1-flash", "DeepSeek V4.1 Flash"], ["openai/gpt-6.1-terra", "GPT 6.1 Terra"],
  ["claude-haiku-5-5", "Claude Haiku 5.5"], ["deterministic-fake", "Demo mode"],
]);
export const modelName = (id: string) => names.get(id) ?? id;

export const SuggestionResponse = Schema.Struct({ suggestion: Suggestion });

export const failureStatus = {
  InvalidRequest: 400,
  NoChangeSuggested: 422,
  GeneratorRefused: 422,
  GeneratorRateLimited: 429,
  GeneratorUnavailable: 502,
  InvalidGeneratorOutput: 502,
  GeneratorMisconfigured: 503,
  UnexpectedFailure: 500,
} satisfies Record<SuggestionRequestError["_tag"] | "UnexpectedFailure", number>;

export const FailureResponse = Schema.Struct({
  error: Schema.Struct({ _tag: Schema.Literals(Struct.keys(failureStatus)), message: Schema.String, rationale: Schema.optionalKey(Schema.String) }),
});
