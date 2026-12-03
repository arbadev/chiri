import { Cause, Clock, Effect, Exit, type Layer, Logger, Result, Schema } from "effect";
import { unreportedUsage, type SuggestionGenerator } from "../../../application/ports/suggestion-generator";
import { listModels, requestSuggestion, suggestionTags } from "../../../application/request-suggestion";
import { GeneratorMisconfigured, InvalidRequest } from "../../../domain/errors";
import { decodeSuggestionRequest } from "../../../domain/request";
import { readBody } from "./body";
import { FailureResponse, failureStatus, modelName, SuggestionResponse } from "./contract";

type HttpError = typeof FailureResponse.Type.error;

function failure({ _tag, message, rationale }: HttpError) {
  return Response.json({ error: { _tag, message, ...(_tag === "NoChangeSuggested" ? { rationale } : {}) } }, { status: failureStatus[_tag] });
}

const encodeSuggestion = Schema.encodeSync(SuggestionResponse);
// Each usage record leaves the server as one JSON line on stdout.
const jsonLines = Logger.layer([Logger.consoleJson]);

type Provider = { readonly name: string; readonly layer: Layer.Layer<SuggestionGenerator> };
type Misconfigured = { _tag: "GeneratorMisconfigured"; message: string };

export function makeModelsHandler(generator: () => (Provider & { label: string }) | Misconfigured) {
  return async function getModels() {
    const provider = generator();
    if ("message" in provider) return failure(provider);
    return Effect.runPromise(listModels.pipe(Effect.provide(provider.layer), Effect.map(ids => ids[0] === undefined
      ? failure(new GeneratorMisconfigured()) : Response.json({ provider: provider.label, default: ids[0], models: ids.map(id => ({ id, name: modelName(id) })) },
        { headers: { "Cache-Control": "private, no-cache" } })), Effect.catch(error => Effect.succeed(failure(error)))));
  };
}

export function makeSuggestionHandler(generator: () => Provider | Misconfigured) {
  return async function postSuggestion(request: Request): Promise<Response> {
    try {
      const result = Effect.gen(function*() {
        const started = yield* Clock.monotonicTimeNanos;
        const input = yield* Effect.tryPromise({
          try: () => readBody(request),
          catch: () => new InvalidRequest({ field: "body" }),
        });
        // Invalid requests are still 400 when no generator is configured, and an interrupted generation still has its tags.
        const tags = suggestionTags(yield* decodeSuggestionRequest(input));
        const provider = generator();
        if ("message" in provider) return yield* Effect.fail(provider);
        const { response } = yield* requestSuggestion(input).pipe(
          Effect.provide(provider.layer),
          Effect.map(({ outcome, usage }) => Result.isSuccess(outcome)
            ? { usage, outcome: "success", response: Response.json(encodeSuggestion({ suggestion: outcome.success })) }
            : { usage, outcome: outcome.failure._tag, response: failure(outcome.failure) }),
          // Exactly one record for every request that reaches a generator, written once its response is ready.
          Effect.onExit(exit => Effect.gen(function*() {
            if (Exit.isFailure(exit)) {
              const failure = Cause.squash(exit.cause);
              if (failure instanceof InvalidRequest || failure instanceof GeneratorMisconfigured) return;
            }
            const latencyMs = Math.round(Number((yield* Clock.monotonicTimeNanos) - started) / 1e6);
            const { outcome, usage } = Exit.isSuccess(exit) ? exit.value
              : { outcome: Cause.hasInterruptsOnly(exit.cause) ? "Interrupted" : "UnexpectedFailure", usage: unreportedUsage };
            yield* Effect.logInfo("suggestion usage").pipe(Effect.annotateLogs({ provider: provider.name, ...tags, outcome, latencyMs, ...usage }));
          })),
        );
        return response;
      }).pipe(Effect.catch(error => Effect.succeed(failure(error))), Effect.provide(jsonLines));
      return await Effect.runPromise(result, { signal: request.signal });
    } catch {
      return failure({ _tag: "UnexpectedFailure", message: "Couldn't generate a suggestion." });
    }
  };
}
