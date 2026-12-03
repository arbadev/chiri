import { Config, ConfigProvider, Effect, Layer, Predicate, Redacted, Result, Schema } from "effect";
import {
  SuggestionGenerator, unreportedUsage, type GenerateRequest, type Generation, type Usage,
} from "../../../application/ports/suggestion-generator";
import {
  GeneratorMisconfigured, GeneratorRateLimited, GeneratorRefused, GeneratorUnavailable, InvalidGeneratorOutput, type SuggestionGeneratorError,
} from "../../../domain/errors";
import { decodeDraft, type SuggestionDraft, suggestionDraftJsonSchema } from "./draft";
import { publicModel } from "./models";
import { estimateCost } from "./prices";
import { buildPrompt } from "./prompt";

const keySetting = Config.schema(Schema.Redacted(Schema.String.check(Schema.isPattern(/\S/))), "OPENROUTER_API_KEY");
const efforts = new Set(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);
const models = Effect.gen(function*() {
  const list = process.env.OPENROUTER_MODELS, effort = process.env.OPENROUTER_EFFORT;
  const entries = list === undefined ? [[process.env.OPENROUTER_MODEL, effort?.trim() ? effort : undefined]]
    : list.split(",").map(entry => entry.trim().split("@"));
  const offered = new Map<string, string | undefined>();
  for (const [candidate, setting, extra] of entries) {
    const id = yield* publicModel(candidate);
    if (!id || (list !== undefined && !slug.test(id)) || offered.has(id) || extra !== undefined || (setting !== undefined && !efforts.has(setting))) {
      return yield* new GeneratorMisconfigured();
    }
    offered.set(id, setting);
  }
  return offered;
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
const parseJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));
const decodeCompletion = Schema.decodeUnknownResult(completionSchema);
const tokens = Schema.optionalKey(Schema.NullOr(Schema.Natural));
// Usage comes with every response (openrouter.ai/docs/use-cases/usage-accounting); cost is in credits, whose base currency is the US dollar.
const isMetered = Schema.is(Schema.Struct({
  prompt_tokens: Schema.Natural, completion_tokens: Schema.Natural,
  prompt_tokens_details: Schema.optionalKey(Schema.Unknown), cost: Schema.optionalKey(Schema.Unknown), is_byok: Schema.optionalKey(Schema.Unknown),
}));
const isCacheCounts = Schema.is(Schema.Struct({ cached_tokens: tokens, cache_write_tokens: tokens }));
const isCost = Schema.is(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)));
const slug = /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*(?::[a-z0-9-]+)?$/i;

function openRouterUsage(model: string, usage: unknown): Usage {
  if (!isMetered(usage)) return { ...unreportedUsage, model };
  const details = usage.prompt_tokens_details;
  // Unreadable cache counts keep the token totals but rule out an estimate.
  const cache = details == null ? { read: 0, write: 0 }
    : isCacheCounts(details) ? { read: details.cached_tokens ?? 0, write: details.cache_write_tokens ?? 0 } : undefined;
  const cacheReadTokens = cache?.read ?? 0, cacheWriteTokens = cache?.write ?? 0;
  // A malformed reported cost is not replaced by a guess; with the writer's own provider key (BYOK) it is only OpenRouter's fee.
  const usd = usage.is_byok === true || (usage.cost != null && !isCost(usage.cost)) ? "unavailable" : isCost(usage.cost) ? usage.cost
    : !cache || cacheReadTokens || cacheWriteTokens ? "unavailable" : estimateCost(model, usage.prompt_tokens, usage.completion_tokens);
  return {
    model, inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens,
    ...(cacheReadTokens ? { cacheReadTokens } : {}), ...(cacheWriteTokens ? { cacheWriteTokens } : {}),
    cost: usd === "unavailable" ? usd : { usd, source: isCost(usage.cost) ? "reported" : "estimate" },
  };
}

function statusFailure(status: number, metadata?: unknown) {
  if (metadata && typeof metadata === "object") {
    const type = "error_type" in metadata && metadata.error_type;
    if (status === 403 && (type === "refusal" || type === "content_policy_violation" ||
        ("reasons" in metadata && Array.isArray(metadata.reasons)) || ("patterns" in metadata && Array.isArray(metadata.patterns)))) {
      return new GeneratorRefused();
    }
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

function readDraft(
  completion: typeof completionSchema.Type, privateField: (field: string) => boolean,
): Effect.Effect<SuggestionDraft, SuggestionGeneratorError> {
  const first = completion.choices?.[0];
  const error = completion.error ?? first?.error;
  if (error) return Effect.fail(statusFailure(error.code, error.metadata));
  if (first?.finish_reason === "content_filter" || first?.finish_reason === "refusal" ||
      first?.native_finish_reason === "refusal" || first?.native_finish_reason === "content_filter" || first?.message?.refusal) {
    return Effect.fail(new GeneratorRefused());
  }
  if (first?.finish_reason === "error") return Effect.fail(new GeneratorUnavailable());
  if (first?.finish_reason !== "stop" || typeof first.message?.content !== "string") return Effect.fail(new InvalidGeneratorOutput());
  return decodeDraft(first.message.content, privateField);
}

/** A paid call counts in the usage record even when its draft fails: keep the serving model and usage after a refusal or an invalid draft. */
export function callOpenRouter(request: GenerateRequest, send: typeof fetch = fetch, privateField?: (field: string) => boolean): Effect.Effect<Generation> {
  return Effect.gen(function*() {
    const offered = yield* models, model = request.model ?? offered.keys().next().value;
    if (model === undefined || !offered.has(model)) return yield* new GeneratorMisconfigured();
    const effort = offered.get(model);
    const key = yield* keySetting.parse(ConfigProvider.fromEnv()).pipe(Effect.mapError(() => new GeneratorMisconfigured()));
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
            ...(effort === undefined ? {} : { reasoning: { effort } }),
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
    const json = yield* parseJson(response.text).pipe(Effect.mapError(() => new InvalidGeneratorOutput()));
    const completion = decodeCompletion(json);
    // A proxy or provider that echoes request headers would hand the key back in its reply: never pass it to the browser or the log.
    const sent = (field: string) => field.includes(apiKey);
    // The call was paid even if the rest of the completion is malformed, so its usage is read either way.
    const meter = Predicate.isObject(json) ? json : {};
    const served = yield* publicModel(meter.model);
    return {
      draft: Result.isFailure(completion)
        ? Result.fail(new InvalidGeneratorOutput())
        : yield* Effect.result(readDraft(completion.success, field => privateField?.(field) || sent(field))),
      usage: openRouterUsage(served && slug.test(served) && !sent(served) ? served : "unavailable", meter.usage),
    };
  }).pipe(Effect.catch(error => Effect.succeed({ draft: Result.fail(error), usage: unreportedUsage })));
}

export function makeOpenRouterGenerator(send: typeof fetch): typeof SuggestionGenerator.Service {
  return { models: Effect.map(models, offered => [...offered.keys()]), generate: request => callOpenRouter(request, send) };
}

export const OpenRouterSuggestionGenerator = Layer.succeed(SuggestionGenerator, makeOpenRouterGenerator((url, init) => fetch(url, init)));
