import { Config, ConfigProvider, Effect, Layer, Redacted, Schema } from "effect";
import { type GenerateRequest, SuggestionGenerator } from "../../../application/ports/suggestion-generator";
import { GeneratorMisconfigured, GeneratorRateLimited, GeneratorRefused, GeneratorUnavailable, InvalidGeneratorOutput, type SuggestionGeneratorError } from "../../../domain/errors";
import { decodeDraft, type SuggestionDraft, suggestionDraftJsonSchema } from "./draft";
import { buildPrompt } from "./prompt";

const nonBlank = Schema.String.check(Schema.isPattern(/\S/));
const config = Config.all({
  key: Config.schema(Schema.Redacted(nonBlank), "OPENROUTER_API_KEY"),
  model: Config.schema(nonBlank, "OPENROUTER_MODEL"),
});

const apiError = Schema.optionalKey(Schema.NullOr(Schema.Struct({ code: Schema.Number, metadata: Schema.optionalKey(Schema.Unknown) })));
const hasErrorMetadata = Schema.is(Schema.Struct({ error: Schema.Struct({ metadata: Schema.Unknown }) }));
const choice = Schema.Struct({
  error: apiError,
  finish_reason: Schema.optionalKey(Schema.Unknown),
  native_finish_reason: Schema.optionalKey(Schema.Unknown),
  message: Schema.optionalKey(Schema.NullOr(Schema.Struct({
    content: Schema.optionalKey(Schema.Unknown), refusal: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }))),
});
const completionSchema = Schema.Struct({
  error: apiError, choices: Schema.optionalKey(Schema.Array(choice)),
  model: Schema.optionalKey(Schema.Unknown), usage: Schema.optionalKey(Schema.Unknown),
});
const decodeCompletion = Schema.decodeUnknownEffect(Schema.fromJsonString(completionSchema));
const hasTokenCounts = Schema.is(Schema.Struct({ prompt_tokens: Schema.Natural, completion_tokens: Schema.Natural }));

function statusFailure(status: number, metadata?: unknown) {
  if (metadata && typeof metadata === "object") {
    const type = "error_type" in metadata && metadata.error_type;
    if (status === 403 && (type === "refusal" || type === "content_policy_violation" ||
        ("reasons" in metadata && Array.isArray(metadata.reasons)) || ("patterns" in metadata && Array.isArray(metadata.patterns)))) return new GeneratorRefused();
    if (status === 400 && (type === "max_tokens_exceeded" || type === "context_length_exceeded")) return new InvalidGeneratorOutput();
    if (status === 402 && "limit_source" in metadata && metadata.limit_source === "openrouter_in_flight_budget") return new GeneratorRateLimited();
  }
  switch (status) {
    case 400: case 401: case 402: case 403: case 404: return new GeneratorMisconfigured();
    case 429: return new GeneratorRateLimited();
    default: return new GeneratorUnavailable();
  }
}

// Only ambiguity in the status code warrants reading diagnostics; never buffer an unbounded error body.
async function readErrorMetadata(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let bytes = 0, text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 16_384) { void reader.cancel().catch(() => undefined); return; }
      text += decoder.decode(value, { stream: true });
    }
    const body: unknown = JSON.parse(text + decoder.decode());
    return hasErrorMetadata(body) ? body.error.metadata : undefined;
  } catch { return; } finally { reader.releaseLock(); }
}

function readDraft(completion: typeof completionSchema.Type, privateField: (field: string) => boolean): Effect.Effect<SuggestionDraft, SuggestionGeneratorError> {
  const first = completion.choices?.[0];
  const error = completion.error ?? first?.error;
  if (error) return Effect.fail(statusFailure(error.code, error.metadata));
  if (first?.finish_reason === "content_filter" || first?.finish_reason === "refusal" ||
      first?.native_finish_reason === "refusal" || first?.native_finish_reason === "content_filter" || first?.message?.refusal) return Effect.fail(new GeneratorRefused());
  if (first?.finish_reason === "error") return Effect.fail(new GeneratorUnavailable());
  if (first?.finish_reason !== "stop" || typeof first.message?.content !== "string") return Effect.fail(new InvalidGeneratorOutput());
  return decodeDraft(first.message.content, privateField);
}

export function callOpenRouter(request: GenerateRequest, send: typeof fetch = fetch, privateField?: (field: string) => boolean) {
  return Effect.gen(function*() {
    const { key, model } = yield* config.parse(ConfigProvider.fromEnv()).pipe(Effect.mapError(() => new GeneratorMisconfigured()));
    const { system, user } = buildPrompt(request);
    const apiKey = Redacted.value(key).trim();
    const response = yield* Effect.tryPromise({
      try: async (signal) => {
        const response = await send("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST", redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model, messages: [{ role: "system", content: system }, { role: "user", content: user }],
            response_format: { type: "json_schema", json_schema: { name: "suggestion", strict: true, schema: suggestionDraftJsonSchema } },
            provider: { require_parameters: true }, max_completion_tokens: 16_000,
          }),
        });
        if (!response.ok) {
          if ([400, 402, 403].includes(response.status)) return { failure: statusFailure(response.status, await readErrorMetadata(response)) };
          void response.body?.cancel().catch(() => undefined);
          return { failure: statusFailure(response.status) };
        }
        return { text: await response.text() };
      },
      catch: () => new GeneratorUnavailable(),
    });
    if (response.failure) return yield* Effect.fail(response.failure);
    const completion = yield* decodeCompletion(response.text).pipe(Effect.mapError(() => new InvalidGeneratorOutput()));
    const draft = yield* Effect.result(readDraft(completion, field => privateField?.(field) || field.includes(apiKey)));
    const usage = completion.usage;
    return { draft, model: typeof completion.model === "string" ? completion.model : undefined,
      usage: hasTokenCounts(usage) ? { input_tokens: usage.prompt_tokens, output_tokens: usage.completion_tokens } : null,
    };
  });
}

export function makeOpenRouterGenerator(send: typeof fetch): typeof SuggestionGenerator.Service {
  return { generate: request => callOpenRouter(request, send).pipe(Effect.flatMap(({ draft }) => Effect.fromResult(draft))) };
}

export const OpenRouterSuggestionGenerator = Layer.succeed(SuggestionGenerator, makeOpenRouterGenerator((url, init) => fetch(url, init)));
