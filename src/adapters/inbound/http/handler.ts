import { Cause, Clock, Effect, Exit, type Layer, Logger, Result, Schema } from "effect";
import { unreportedUsage, type SuggestionGenerator } from "../../../application/ports/suggestion-generator";
import { requestSuggestion, suggestionTags } from "../../../application/request-suggestion";
import { InvalidRequest } from "../../../domain/errors";
import { decodeSuggestionRequest } from "../../../domain/request";
import { FailureResponse, failureStatus, SuggestionResponse } from "./contract";

type HttpError = typeof FailureResponse.Type.error;

function failure({ _tag, message, rationale }: HttpError) {
  return Response.json({ error: { _tag, message, ...(_tag === "NoChangeSuggested" ? { rationale } : {}) } }, { status: failureStatus[_tag] });
}

// Six fully JSON-escaped 100k strings plus their instructions and the envelope fit in 4 MiB.
const maxBodyBytes = 4 * 1024 * 1024;
async function readBody(request: Request): Promise<unknown> {
  const type = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (!request.body || type !== "application/json") throw new InvalidRequest({ field: "body" });
  const reader = request.body.getReader(), decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      bytes += value.byteLength;
      if (bytes > maxBodyBytes) throw new InvalidRequest({ field: "body" });
      text += decoder.decode(value, { stream: true });
    }
  } catch (e) {
    void reader.cancel().catch(() => {});
    throw e;
  } finally { reader.releaseLock(); }
}

const encodeSuggestion = Schema.encodeSync(SuggestionResponse);
// Each usage record leaves the server as one JSON line on stdout.
const jsonLines = Logger.layer([Logger.consoleJson]);

export function makeSuggestionHandler(
  generator: () => { readonly name: string; readonly layer: Layer.Layer<SuggestionGenerator> } | { _tag: "GeneratorMisconfigured"; message: string },
) {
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
