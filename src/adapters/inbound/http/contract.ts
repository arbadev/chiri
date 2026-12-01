import { Schema, Struct } from "effect";
import type { SuggestionRequestError } from "../../../domain/errors";
import { Suggestion } from "../../../domain/model";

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
