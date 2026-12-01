import { Effect, type Layer, Schema } from "effect";
import type { SuggestionGenerator } from "../../../application/ports/suggestion-generator";
import { requestSuggestion } from "../../../application/request-suggestion";
import { InvalidRequest } from "../../../domain/errors";
import { decodeSuggestionRequest } from "../../../domain/request";
import { FailureResponse, failureStatus, SuggestionResponse } from "./contract";

type HttpError = typeof FailureResponse.Type.error;

function failure({ _tag, message, rationale }: HttpError) {
  return Response.json({ error: { _tag, message, ...(_tag === "NoChangeSuggested" ? { rationale } : {}) } }, { status: failureStatus[_tag] });
}

const encodeSuggestion = Schema.encodeSync(SuggestionResponse);

export function makeSuggestionHandler(generator: () => Layer.Layer<SuggestionGenerator> | { _tag: "GeneratorMisconfigured"; message: string }) {
  return async function postSuggestion(request: Request): Promise<Response> {
    try {
      const result = Effect.gen(function*() {
        const input = yield* Effect.tryPromise({
          try: (): Promise<unknown> => request.json(),
          catch: () => new InvalidRequest({ field: "body" }),
        });
        const provider = generator();
        if ("message" in provider) {
          // Invalid requests are still 400 when no generator is configured.
          yield* decodeSuggestionRequest(input);
          return yield* Effect.fail(provider);
        }
        return yield* Effect.provide(requestSuggestion(input), provider);
      }).pipe(Effect.match({
        onFailure: failure,
        onSuccess: (suggestion) => Response.json(encodeSuggestion({ suggestion })),
      }));
      return await Effect.runPromise(result, { signal: request.signal });
    } catch {
      return failure({ _tag: "UnexpectedFailure", message: "Couldn't generate a suggestion." });
    }
  };
}
