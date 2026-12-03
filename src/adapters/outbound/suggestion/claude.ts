import Anthropic from "@anthropic-ai/sdk";
import { Config, ConfigProvider, Effect, Layer, Option, Redacted, Result, Schema } from "effect";
import {
  SuggestionGenerator, unreportedUsage, type GenerateRequest, type Generation, type Usage,
} from "../../../application/ports/suggestion-generator";
import {
  GeneratorMisconfigured, GeneratorRateLimited, GeneratorRefused, GeneratorUnavailable, InvalidGeneratorOutput,
} from "../../../domain/errors";
import { decodeDraft, suggestionDraftJsonSchema, type SuggestionDraft } from "./draft";
import { publicModel } from "./models";
import { estimateCost, usInferenceMultiplier } from "./prices";
import { buildPrompt } from "./prompt";

const configuredModel = Effect.gen(function*() {
  const setting = Config.schema(Schema.NonEmptyString, "CLAUDE_MODEL").pipe(Config.withDefault("claude-haiku-5-5"));
  const id = yield* setting.parse(ConfigProvider.fromEnv()).pipe(Effect.mapError(() => new GeneratorMisconfigured()));
  return (yield* publicModel(id)) ?? (yield* new GeneratorMisconfigured());
});
const settings = Config.all({
  key: Config.schema(Schema.Redacted(Schema.String.check(Schema.isPattern(/^\S+$/))), "ANTHROPIC_API_KEY"),
  workspace: Config.schema(Schema.String.check(Schema.isPattern(/^[!-~]+$/)), "ANTHROPIC_WORKSPACE_ID").pipe(Config.option),
  effort: Config.schema(Schema.Literals(["low", "medium", "high", "xhigh", "max"]), "CLAUDE_EFFORT").pipe(Config.withDefault("low")),
  fallback: Config.schema(Schema.Literals(["default", "off"]), "CLAUDE_REFUSAL_FALLBACK").pipe(Config.withDefault("default")),
});

function requestFailure(cause: unknown) {
  if (cause instanceof Anthropic.AuthenticationError || cause instanceof Anthropic.PermissionDeniedError ||
      cause instanceof Anthropic.NotFoundError || cause instanceof Anthropic.BadRequestError || cause instanceof Anthropic.PaymentRequiredError) {
    return new GeneratorMisconfigured();
  }
  if (cause instanceof Anthropic.RateLimitError) return new GeneratorRateLimited();
  if (cause instanceof SyntaxError) return new InvalidGeneratorOutput();
  return new GeneratorUnavailable();
}

function readDraft(
  message: Anthropic.Message | Anthropic.Beta.BetaMessage, privateField: (field: string) => boolean,
): Effect.Effect<SuggestionDraft, InvalidGeneratorOutput | GeneratorRefused> {
  if (message?.stop_reason === "refusal") return Effect.fail(new GeneratorRefused());
  if (message?.stop_reason !== "end_turn" || !Array.isArray(message.content)) return Effect.fail(new InvalidGeneratorOutput());
  const blocks = message.content.filter(block => block?.type === "text");
  if (!blocks.every(block => typeof block.text === "string")) return Effect.fail(new InvalidGeneratorOutput());
  return decodeDraft(blocks.map(block => block.text).join(""), privateField);
}

const tokens = Schema.optionalKey(Schema.NullOr(Schema.Natural));
const Attempt = Schema.Struct({
  input_tokens: Schema.Natural, output_tokens: Schema.Natural, cache_creation_input_tokens: tokens, cache_read_input_tokens: tokens,
});
const isAttempt = Schema.is(Attempt);
const isUsInference = Schema.is(Schema.Struct({ inference_geo: Schema.Literal("us") }));
const claudeModel = /^claude-(?:[a-z]+-)?(?:preview|\d+(?:-\d+)*(?:-[a-z]+)?(?:-\d+)?)$/;

function claudeUsage(
  message: { readonly stop_reason?: unknown; readonly usage?: unknown } | null, model: string,
): Usage {
  const usage = message?.usage;
  // A fallback's serving attempt occurs in both places. Never add the top level to the iterations.
  const attempts: unknown = usage && typeof usage === "object" && "iterations" in usage && usage.iterations != null ? usage.iterations : [usage];
  if (!Array.isArray(attempts) || !attempts.length || !attempts.every(isAttempt)) return { ...unreportedUsage, model };
  const sum = (count: (attempt: typeof Attempt.Type) => number | null | undefined) => attempts.reduce((total, attempt) => total + (count(attempt) ?? 0), 0);
  const inputTokens = sum(a => a.input_tokens), outputTokens = sum(a => a.output_tokens);
  const cacheWriteTokens = sum(a => a.cache_creation_input_tokens), cacheReadTokens = sum(a => a.cache_read_input_tokens);
  // Each attempt bills at its own model's rate and a refusal's charge depends on its category and timing,
  // so only one completed attempt with no cached tokens is priced (platform.claude.com refusals-and-fallback, pricing).
  const usd = attempts.length === 1 && message?.stop_reason !== "refusal" && !cacheWriteTokens && !cacheReadTokens
    ? estimateCost(model, inputTokens, outputTokens, isUsInference(usage) ? usInferenceMultiplier : 1) : "unavailable";
  return {
    model, inputTokens, outputTokens, ...(cacheReadTokens ? { cacheReadTokens } : {}), ...(cacheWriteTokens ? { cacheWriteTokens } : {}),
    cost: usd === "unavailable" ? usd : { usd, source: "estimate" },
  };
}

/** A paid call counts in the usage record even when its draft fails: keep the serving model and usage after a refusal or an invalid draft. */
export function callClaude(
  request: GenerateRequest, fetch: typeof globalThis.fetch = globalThis.fetch, privateField?: (field: string) => boolean, timeout = 60_000,
): Effect.Effect<Generation> {
  return Effect.gen(function*() {
    const model = yield* configuredModel;
    if (request.model !== undefined && request.model !== model) return yield* new GeneratorMisconfigured();
    const { key, workspace, effort, fallback } = yield* settings.parse(ConfigProvider.fromEnv()).pipe(
      Effect.mapError(() => new GeneratorMisconfigured()),
    );
    const { system, user } = buildPrompt(request, model);
    const apiKey = Redacted.value(key);
    // The SDK timer stops at response headers; the same deadline must cover the JSON body too.
    const message = yield* Effect.tryPromise({
      try: async (signal) => {
        const client = new Anthropic({
          apiKey, baseURL: "https://api.anthropic.com", fetch, fetchOptions: { redirect: "error" },
          defaultHeaders: Option.isSome(workspace) ? { "anthropic-workspace-id": workspace.value } : undefined,
          maxRetries: 0, timeout, logLevel: "off", openTelemetry: false,
        });
        const body = {
          model, max_tokens: 16_000, system, messages: [{ role: "user" as const, content: user }],
          output_config: { effort, format: { type: "json_schema" as const, schema: suggestionDraftJsonSchema } },
        };
        return fallback === "off" ? await client.messages.create(body, { signal }) : await client.beta.messages.create({
          ...body, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        }, { signal });
      },
      catch: requestFailure,
    }).pipe(Effect.timeoutOrElse({ duration: timeout, orElse: () => Effect.fail(new GeneratorUnavailable()) }));
    // A proxy or provider that echoes request headers would hand the key or workspace back: never pass either to the browser or the log.
    const sent = (field: string) => field.includes(apiKey) || (Option.isSome(workspace) && field.includes(workspace.value));
    const served = yield* publicModel(message?.model);
    return { draft: yield* Effect.result(readDraft(message, field => privateField?.(field) || sent(field))),
      usage: claudeUsage(message, served && claudeModel.test(served) && !sent(served) ? served : "unavailable") };
  }).pipe(Effect.catch(error => Effect.succeed({ draft: Result.fail(error), usage: unreportedUsage })));
}

export function makeClaudeGenerator(fetch?: typeof globalThis.fetch, timeout?: number): typeof SuggestionGenerator.Service {
  return {
    models: Effect.map(configuredModel, model => [model]),
    generate: request => callClaude(request, fetch, undefined, timeout),
  };
}

export const ClaudeSuggestionGenerator = Layer.succeed(SuggestionGenerator, makeClaudeGenerator());
