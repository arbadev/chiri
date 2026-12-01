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

// Six fully JSON-escaped 100k strings plus their instructions and the envelope fit in 4 MiB.
const maxBodyBytes = 4 * 1024 * 1024;
async function readBody(request: Request): Promise<unknown> {
  const type = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  // Keep headerless JSON clients compatible; browsers must send application/json.
  const plainClient = (!type || type === "text/plain") && !request.headers.has("origin") && !request.headers.has("sec-fetch-mode");
  if (!request.body || (type !== "application/json" && !plainClient)) throw new InvalidRequest({ field: "body" });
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

export function makeSuggestionHandler(generator: () => Layer.Layer<SuggestionGenerator> | { _tag: "GeneratorMisconfigured"; message: string }) {
  return async function postSuggestion(request: Request): Promise<Response> {
    try {
      const result = Effect.gen(function*() {
        const input = yield* Effect.tryPromise({
          try: () => readBody(request),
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
