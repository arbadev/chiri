import { Effect, type Layer, Schema } from "effect";
import type { SuggestionGenerator } from "../../../application/ports/suggestion-generator";
import { requestSuggestion } from "../../../application/request-suggestion";
import { InvalidRequest } from "../../../domain/errors";
import { FailureResponse, failureStatus, SuggestionResponse } from "./contract";

type HttpError = typeof FailureResponse.Type.error;

function failure({ _tag, message }: HttpError) {
  return Response.json({ error: { _tag, message } }, { status: failureStatus[_tag] });
}

const encodeSuggestion = Schema.encodeSync(SuggestionResponse);

export function makeSuggestionHandler(generator: () => Layer.Layer<SuggestionGenerator, HttpError>) {
  return async function postSuggestion(request: Request): Promise<Response> {
    try {
      const result = Effect.tryPromise({
        try: (): Promise<unknown> => request.json(),
        catch: () => new InvalidRequest({ field: "body" }),
      }).pipe(
        Effect.flatMap((input) => Effect.provide(requestSuggestion(input), generator())),
        Effect.match({
          onFailure: failure,
          onSuccess: (suggestion) => Response.json(encodeSuggestion({ suggestion })),
        }),
      );
      return await Effect.runPromise(result, { signal: request.signal });
    } catch {
      return failure({ _tag: "UnexpectedFailure", message: "Couldn't generate a suggestion." });
    }
  };
}
