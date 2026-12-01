import { Effect, Schema } from "effect";
import { GeneratorMisconfigured, GeneratorRateLimited, GeneratorRefused, GeneratorUnavailable, InvalidGeneratorOutput, InvalidRequest, NoChangeSuggested, type SuggestionRequestError } from "../../../../domain/errors";
import type { SuggestionRequest } from "../../../../domain/request";
import { FailureResponse, SuggestionResponse } from "../../http/contract";

function requestError(error: typeof FailureResponse.Type.error): SuggestionRequestError {
  switch (error._tag) {
    case "InvalidRequest": return new InvalidRequest({ field: "body" });
    case "NoChangeSuggested": return new NoChangeSuggested({ rationale: error.rationale ?? "" });
    case "GeneratorMisconfigured": return new GeneratorMisconfigured();
    case "GeneratorRefused": return new GeneratorRefused();
    case "GeneratorRateLimited": return new GeneratorRateLimited();
    case "InvalidGeneratorOutput": return new InvalidGeneratorOutput();
    case "UnexpectedFailure":
    case "GeneratorUnavailable": return new GeneratorUnavailable();
  }
}

export function postSuggestion(input: SuggestionRequest, signal: AbortSignal) {
  const invalid = () => new InvalidGeneratorOutput();
  return Effect.gen(function*() {
    const response = yield* Effect.tryPromise({
      try: () => fetch("/api/suggestions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal }),
      catch: () => new GeneratorUnavailable(),
    });
    const json = yield* Effect.tryPromise({ try: (): Promise<unknown> => response.json(), catch: invalid });
    if (!response.ok) {
      const { error } = yield* Schema.decodeUnknownEffect(FailureResponse)(json).pipe(Effect.mapError(invalid));
      return yield* Effect.fail(requestError(error));
    }
    const { suggestion } = yield* Schema.decodeUnknownEffect(SuggestionResponse)(json).pipe(Effect.mapError(invalid));
    return suggestion;
  });
}
